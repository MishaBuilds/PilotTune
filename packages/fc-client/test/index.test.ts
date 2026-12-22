import { describe, expect, it } from 'vitest';
import { FC_CLIENT_AVAILABLE, FC_CLIENT_PACKAGE } from '../src/index.js';

describe('@pilottune/fc-client v0.2 stub', () => {
  it('is explicitly unavailable in v0.1', () => {
    expect(FC_CLIENT_PACKAGE).toBe('@pilottune/fc-client');
    expect(FC_CLIENT_AVAILABLE).toBe(false);
  });
});
