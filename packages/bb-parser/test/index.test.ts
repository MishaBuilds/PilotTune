import { describe, expect, it } from 'vitest';
import { BB_PARSER_PACKAGE } from '../src/index.js';

describe('@pilottune/bb-parser skeleton', () => {
  it('exposes its package identity', () => {
    expect(BB_PARSER_PACKAGE).toBe('@pilottune/bb-parser');
  });
});
