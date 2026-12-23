/**
 * Opt-in smoke test on real Betaflight logs ([VERIFY] V-3).
 *
 * Run: `PILOTTUNE_REAL_LOGS=C:\path\to\logs pnpm test:real`
 * (the variable accepts a directory or a `;`/`,`-separated list of paths).
 * Logs are read in place and never copied or committed: they may contain
 * craft names, GPS home points, and other personal data.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AutoDetectBlackboxParser } from '../src/index.js';
import { collectEvents } from './helpers/log-text.js';
import { resolveRealLogRoots } from './helpers/real-log-roots.js';

// Relative paths resolve from where pnpm was invoked, not the package chdir.
const roots = resolveRealLogRoots(
  process.env.PILOTTUNE_REAL_LOGS,
  process.env.INIT_CWD ?? process.cwd(),
);

async function collectLogFiles(root: string): Promise<string[]> {
  const info = await stat(root);
  if (info.isFile()) return /\.(bbl|bfl)$/i.test(root) ? [root] : [];
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) files.push(...(await collectLogFiles(path)));
    else if (/\.(bbl|bfl)$/i.test(entry.name)) files.push(path);
  }
  return files;
}

describe.skipIf(roots.length === 0)('real Betaflight logs (opt-in, V-3)', () => {
  it('parses every provided .bbl/.bfl without a terminal error', async () => {
    const files = (await Promise.all(roots.map(collectLogFiles))).flat();
    expect(files.length).toBeGreaterThan(0);
    let parsed = 0;
    for (const file of files) {
      const bytes = new Uint8Array(await readFile(file));
      async function* chunks(): AsyncIterable<Uint8Array> {
        for (let i = 0; i < bytes.length; i += 1 << 20) yield bytes.slice(i, i + (1 << 20));
      }
      const events = await collectEvents(new AutoDetectBlackboxParser().parse(chunks()));
      const last = events[events.length - 1];
      if (last?.type === 'error' && last.error.code === 'VERSION_UNSUPPORTED') {
        // A mixed directory may contain logs from older, unsupported families;
        // the version gate rejects them by design (ADR-007).
        continue;
      }
      expect(events[0]?.type, file).toBe('header');
      expect(last?.type, file).toBe('summary');
      if (last?.type === 'summary') expect(last.summary.totalFrames, file).toBeGreaterThan(0);
      parsed++;
    }
    // At least one log of an accepted family must actually decode.
    expect(parsed).toBeGreaterThan(0);
  }, 300_000);
});
