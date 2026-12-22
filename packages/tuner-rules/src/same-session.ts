/**
 * Same-session gate (docs/03-DATA-CONTRACTS.md section 3, rules 1-9).
 *
 * A `diff all` backup and a gated log header are the same session only when
 * their firmware families match and at least one identity field is present on
 * both sides with equal values after comparison-specific normalization:
 * outer ASCII trim, git hash lowercased, craft name / build date
 * case-sensitive. Internal whitespace is preserved.
 */
import { asciiTrim } from './ascii.js';
import type {
  BetaflightFamily,
  CraftIdentity,
  IdentityField,
  IdentityFieldCheck,
  RawCliBackup,
  SameSessionCheck,
  SameSessionStatus,
} from './types.js';

/** Log-side identity input: the gated header identity plus its family. */
export interface LogIdentitySource {
  readonly identity: CraftIdentity;
  readonly family: BetaflightFamily;
}

type IdentityMode = 'case-sensitive' | 'lowercase';

function checkIdentityField(
  field: IdentityField,
  backupValue: string | null,
  logValue: string | null,
  mode: IdentityMode,
): IdentityFieldCheck {
  if (backupValue === null || logValue === null) {
    return { field, backupValue, logValue, match: null };
  }
  let backup = asciiTrim(backupValue);
  let log = asciiTrim(logValue);
  if (mode === 'lowercase') {
    backup = backup.toLowerCase();
    log = log.toLowerCase();
  }
  return { field, backupValue, logValue, match: backup === log };
}

/**
 * Status precedence (rules 3-6): missing-backup > firmware-mismatch >
 * mismatch (any both-present unequal field) > insufficient-identity (zero
 * comparable fields) > verified. `pairVerified === (status === 'verified')`.
 * A null log source (Full Loop without a log header) leaves every field
 * one-sided, which is zero comparable fields, not a verification.
 */
export function matchSameSession(
  backup: RawCliBackup | null,
  log: LogIdentitySource | null,
): SameSessionCheck {
  const logFamily = log === null ? null : log.family;
  const logIdentity: CraftIdentity =
    log === null ? { craftName: null, buildDate: null, gitHash: null } : log.identity;
  if (backup === null) {
    return {
      status: 'missing-backup',
      backupSha256: null,
      backupFirmware: null,
      logFirmware: logFamily,
      fields: [],
      pairVerified: false,
    };
  }
  const fields: IdentityFieldCheck[] = [
    checkIdentityField('craftName', backup.identity.craftName, logIdentity.craftName, 'case-sensitive'),
    checkIdentityField('buildDate', backup.identity.buildDate, logIdentity.buildDate, 'case-sensitive'),
    checkIdentityField('gitHash', backup.identity.gitHash, logIdentity.gitHash, 'lowercase'),
  ];
  let comparable = 0;
  let contradicted = false;
  for (const field of fields) {
    if (field.backupValue !== null && field.logValue !== null) {
      comparable++;
      if (field.match === false) contradicted = true;
    }
  }
  let status: SameSessionStatus;
  if (logFamily !== null && backup.version.family !== logFamily) status = 'firmware-mismatch';
  else if (contradicted) status = 'mismatch';
  else if (comparable === 0) status = 'insufficient-identity';
  else status = 'verified';
  return {
    status,
    backupSha256: backup.sha256,
    backupFirmware: backup.version.family,
    logFirmware: logFamily,
    fields,
    pairVerified: status === 'verified',
  };
}

/**
 * Stick-First has no log pair and is explicitly not a same-session
 * verification (rule 9): empty fields, backup hash and family retained,
 * `logFirmware: null`, `pairVerified: false`.
 */
export function stickFirstSameSession(backup: RawCliBackup): SameSessionCheck {
  return {
    status: 'not-applicable-stick-first',
    backupSha256: backup.sha256,
    backupFirmware: backup.version.family,
    logFirmware: null,
    fields: [],
    pairVerified: false,
  };
}
