/**
 * Resolve the opt-in real-log roots from `PILOTTUNE_REAL_LOGS`.
 *
 * pnpm runs scripts inside the package directory, so a relative path typed by
 * the user must resolve against where they invoked pnpm (`INIT_CWD`) or the
 * repository root, never the package chdir. Absolute paths pass through.
 */
import { isAbsolute, resolve } from 'node:path';

export function resolveRealLogRoots(raw: string | undefined, baseDir: string): string[] {
  return (raw ?? '')
    .split(/[;,]/)
    .map((root) => root.trim())
    .filter((root) => root !== '')
    .map((root) => (isAbsolute(root) ? root : resolve(baseDir, root)));
}
