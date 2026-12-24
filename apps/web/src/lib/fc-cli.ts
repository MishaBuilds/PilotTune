/**
 * Extract only plain `set key = value` lines from a generated CLI block.
 * Comments and anything else are dropped here; `fc-client` re-validates each
 * command before it writes, so this helper cannot widen the write surface.
 */
export function setCommandsFromCliBlock(block: string): string[] {
  return block
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('set ') && !line.startsWith('#'));
}

/** A WebSerial write binds to the plan's evidence SHA, not to the session SHA itself. */
export function planBackupMatches(
  plan: { readonly backupSha256: string } | null,
  sessionBackupSha256: string | null,
): boolean {
  return (
    plan !== null &&
    sessionBackupSha256 !== null &&
    plan.backupSha256 === sessionBackupSha256
  );
}
