/**
 * StickFirstAudit builder (docs/03-DATA-CONTRACTS.md section 2.2, FR-7).
 * Exactly one item per StickFirstAuditItemId, in a fixed order. CLI keys are
 * adapter-resolved per firmware family; generic code never guesses key names.
 * Missing values keep presence 'missing', rawSummary null, and a
 * MISSING_CLI_KEY issue; nothing is filled from defaults.
 */
import { stickFirstCliKeys } from './adapters.js';
import { findCliSetting, parseCliSettings } from './cli-settings.js';
import type {
  CliIssue,
  ParsedCliSetting,
  RawCliBackup,
  StickFirstAudit,
  StickFirstAuditItem,
  StickFirstAuditItemId,
} from './types.js';

/** Fixed canonical order; exactly one item per id. */
export const STICK_FIRST_ITEM_ORDER: readonly StickFirstAuditItemId[] = [
  'firmware-version',
  'rpm-filters',
  'motor-poles',
  'dyn-idle',
  'thrust-linear',
  'vbat-sag-compensation',
  'yaw-spin-recovery',
];

export function buildStickFirstAudit(backup: RawCliBackup): StickFirstAudit {
  const settings = parseCliSettings(backup);
  const family = backup.version.family;
  const items: StickFirstAuditItem[] = STICK_FIRST_ITEM_ORDER.map((id) => {
    const cliKeys = stickFirstCliKeys(family, id);
    const values: ParsedCliSetting[] = [];
    const issues: CliIssue[] = [];
    for (const key of cliKeys) {
      const setting = findCliSetting(settings, key);
      if (setting === null) {
        issues.push({
          code: 'MISSING_CLI_KEY',
          key,
          rawValue: null,
          message: `${key} is absent from the diff all backup`,
        });
        continue;
      }
      values.push(setting);
    }
    // firmware-version uses the gated raw version text; a gated backup
    // always carries a version, so that item is always present.
    const presence =
      id === 'firmware-version' || (cliKeys.length > 0 && values.length === cliKeys.length)
        ? 'present'
        : 'missing';
    const rawSummary =
      id === 'firmware-version'
        ? backup.version.raw
        : values.length > 0
          ? values.map((setting) => `${setting.key}=${setting.rawValue}`).join('; ')
          : null;
    return { id, cliKeys, values, rawSummary, presence, issues };
  });
  return { mode: 'stick-first', version: backup.version, items };
}

/** Does the audit cover exactly one item per StickFirstAuditItemId? */
export function isStickFirstAuditComplete(audit: StickFirstAudit): boolean {
  if (audit.items.length !== STICK_FIRST_ITEM_ORDER.length) return false;
  return STICK_FIRST_ITEM_ORDER.every((id, index) => audit.items[index]?.id === id);
}
