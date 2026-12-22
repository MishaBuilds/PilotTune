/**
 * Offline and boundary assertions: `@pilottune/fc-client` must stay absent
 * from the app's dependencies (v0.2 stub, no v0.1 runtime import path), and
 * no test here performs network calls.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const packageJson = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'),
) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

describe('apps/web dependency boundary', () => {
  it('has no fc-client dependency', () => {
    expect(packageJson.dependencies?.['@pilottune/fc-client']).toBeUndefined();
    expect(packageJson.devDependencies?.['@pilottune/fc-client']).toBeUndefined();
  });
});
