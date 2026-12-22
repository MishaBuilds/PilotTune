/**
 * ASCII-only trim. The same-session gate compares identity strings after
 * trimming ASCII whitespace while preserving internal whitespace exactly
 * (docs/03-DATA-CONTRACTS.md section 3, rule 2).
 */

/** ASCII whitespace: tab, LF, VT, FF, CR, space. */
function isAsciiWhitespace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

/** Trim leading and trailing ASCII whitespace; keep internal whitespace. */
export function asciiTrim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isAsciiWhitespace(value.charCodeAt(start))) start++;
  while (end > start && isAsciiWhitespace(value.charCodeAt(end - 1))) end--;
  return value.slice(start, end);
}
