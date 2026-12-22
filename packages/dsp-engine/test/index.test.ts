import { describe, expect, it } from 'vitest';
import { DSP_ENGINE_PACKAGE } from '../src/index.js';

describe('@pilottune/dsp-engine skeleton', () => {
  it('exposes its package identity', () => {
    expect(DSP_ENGINE_PACKAGE).toBe('@pilottune/dsp-engine');
  });
});
