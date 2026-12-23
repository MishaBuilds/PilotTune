import { isAbsolute, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveRealLogRoots } from './helpers/real-log-roots.js';

const BASE = join(process.cwd(), 'repo-root');

describe('resolveRealLogRoots', () => {
  it('returns no roots when the variable is unset or empty', () => {
    expect(resolveRealLogRoots(undefined, BASE)).toEqual([]);
    expect(resolveRealLogRoots('  ', BASE)).toEqual([]);
  });

  it('resolves a relative path against the invocation directory', () => {
    // pnpm chdirs into the package; the user typed the path from the repo root.
    expect(resolveRealLogRoots('fixtures/local', BASE)).toEqual([resolve(BASE, 'fixtures/local')]);
  });

  it('keeps absolute paths unchanged', () => {
    const absolute = join(BASE, 'logs');
    expect(isAbsolute(absolute)).toBe(true);
    expect(resolveRealLogRoots(absolute, BASE)).toEqual([absolute]);
  });

  it('accepts a ; or , separated list, trims entries, and skips empties', () => {
    const absolute = join(BASE, 'other');
    expect(resolveRealLogRoots(` fixtures/local ; ${absolute},,`, BASE)).toEqual([
      resolve(BASE, 'fixtures/local'),
      absolute,
    ]);
  });
});
