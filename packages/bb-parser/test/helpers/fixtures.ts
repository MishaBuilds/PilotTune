/** Access to committed fixture files (read-only). */
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'fixtures');

export function fixturePath(relative: string): string {
  return join(FIXTURES_ROOT, relative);
}

export async function readFixture(relative: string): Promise<string> {
  return readFile(fixturePath(relative), 'utf8');
}

export async function readFixtureMeta(relative: string): Promise<Record<string, unknown>> {
  const text = await readFile(`${fixturePath(relative)}.meta.json`, 'utf8');
  return JSON.parse(text) as Record<string, unknown>;
}
