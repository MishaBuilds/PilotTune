import { describe, expect, it } from 'vitest';
import { STICK_CAPTURE_PACKAGE } from '../src/index.js';

describe('@pilottune/stick-capture skeleton', () => {
  it('exposes its package identity', () => {
    expect(STICK_CAPTURE_PACKAGE).toBe('@pilottune/stick-capture');
  });
});
