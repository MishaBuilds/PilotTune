/**
 * ASCII whitespace trim (docs/03-DATA-CONTRACTS.md section 3 rule 2):
 * strip leading/trailing ASCII whitespace only; never alter internal
 * whitespace.
 */
const ASCII_WS = ' \t\n\r\f\u000b';

export function asciiTrim(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && ASCII_WS.includes(text.charAt(start))) start++;
  while (end > start && ASCII_WS.includes(text.charAt(end - 1))) end--;
  return text.slice(start, end);
}
