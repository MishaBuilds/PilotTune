import { describe, expect, it } from 'vitest';
import { TUNER_RULES_PACKAGE } from '../src/index.js';

describe('@pilottune/tuner-rules skeleton', () => {
  it('exposes its package identity', () => {
    expect(TUNER_RULES_PACKAGE).toBe('@pilottune/tuner-rules');
  });
});
