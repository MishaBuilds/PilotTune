/**
 * Firmware version gate (docs/03-DATA-CONTRACTS.md section 1).
 *
 * The gate runs before any CLI key mapping or log column normalization.
 * Accepted families: BF 4.5.x -> '4.5', 2025.12.x -> '2025.12',
 * 2026.12.x and any later calendar version (2027.03, ...) -> '2026.12+'.
 * Everything else, including missing and malformed versions, is rejected
 * with the raw version text retained.
 */
import type {
  BetaflightFamily,
  BetaflightVersion,
  VersionGateResult,
} from './types.js';

/**
 * First version-shaped token in a text: digits.digits[.digits] not glued to
 * other identifier characters. Used on `# version` payload lines and
 * `H Firmware revision:` header values, where the first such token is the
 * firmware version (e.g. "Betaflight 4.5.0" -> "4.5.0").
 */
const VERSION_TOKEN_RE =
  /(?<![0-9A-Za-z_.])(\d{1,4}\.\d{1,2}(?:\.\d{1,4})?)(?![0-9.])/;

/** Strict single-token shape used once a candidate token has been isolated. */
const STRICT_VERSION_RE = /^(\d{1,4})\.(\d{1,2})(?:\.(\d{1,4}))?$/;

export interface VersionNumbers {
  readonly major: number;
  readonly minor: number;
  readonly patch: number | null;
}

export function firstVersionToken(text: string): string | null {
  const match = VERSION_TOKEN_RE.exec(text);
  return match === null ? null : match[1] ?? null;
}

export function parseVersionNumbers(token: string): VersionNumbers | null {
  const match = STRICT_VERSION_RE.exec(token);
  if (match === null) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patchText = match[3];
  const patch = patchText === undefined ? null : Number(patchText);
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return null;
  if (patch !== null && !Number.isFinite(patch)) return null;
  return { major, minor, patch };
}

/**
 * Family mapping (normative):
 * - 4.5.x -> '4.5'; other 4.x unsupported.
 * - 2025.12 -> '2025.12'; other 2025.x unsupported.
 * - 2026.12 -> '2026.12+'.
 * - 2027 and later calendar versions -> '2026.12+'.
 */
export function familyForVersion(major: number, minor: number): BetaflightFamily | null {
  if (major === 4) return minor === 5 ? '4.5' : null;
  if (major === 2025) return minor === 12 ? '2025.12' : null;
  if (major === 2026) return minor === 12 ? '2026.12+' : null;
  if (major >= 2027) return '2026.12+';
  return null;
}

/** Strict parse of an isolated version token into a gated version, or null. */
export function parseBetaflightVersion(token: string): BetaflightVersion | null {
  const numbers = parseVersionNumbers(token);
  if (numbers === null) return null;
  const family = familyForVersion(numbers.major, numbers.minor);
  if (family === null) return null;
  return {
    family,
    raw: token,
    major: numbers.major,
    minor: numbers.minor,
    patch: numbers.patch,
  };
}

/**
 * Gate a raw version text (a `# version` payload text, an `H Firmware revision`
 * value, or an already isolated token). `null` means no version text exists at
 * all. The raw text is retained in every rejection result.
 */
export function gateVersion(rawVersion: string | null): VersionGateResult {
  if (rawVersion === null) {
    return { ok: false, code: 'VERSION_HEADER_MISSING', rawVersion: null };
  }
  const token = firstVersionToken(rawVersion);
  if (token === null) {
    return { ok: false, code: 'VERSION_UNPARSEABLE', rawVersion };
  }
  const numbers = parseVersionNumbers(token);
  if (numbers === null) {
    return { ok: false, code: 'VERSION_UNPARSEABLE', rawVersion };
  }
  const family = familyForVersion(numbers.major, numbers.minor);
  if (family === null) {
    return { ok: false, code: 'VERSION_UNSUPPORTED', rawVersion: token };
  }
  return {
    ok: true,
    version: {
      family,
      raw: token,
      major: numbers.major,
      minor: numbers.minor,
      patch: numbers.patch,
    },
  };
}
