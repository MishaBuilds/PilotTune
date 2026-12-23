/**
 * Offline and boundary assertions: `@pilottune/fc-client` is a v0.2
 * workspace dependency used only by the explicit, optional WebSerial panel.
 * No test here performs network calls.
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
  it('takes fc-client from the workspace for the optional v0.2 panel', () => {
    expect(packageJson.dependencies?.['@pilottune/fc-client']).toBe('workspace:*');
  });
});
