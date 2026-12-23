import { describe, expect, it } from 'vitest';
import {
  FC_CLIENT_AVAILABLE,
  FC_CLIENT_EXPERIMENTAL,
  FC_CLIENT_PACKAGE,
} from '../src/index.js';

describe('@pilottune/fc-client v0.2', () => {
  it('is available but explicitly experimental', () => {
    expect(FC_CLIENT_PACKAGE).toBe('@pilottune/fc-client');
    expect(FC_CLIENT_AVAILABLE).toBe(true);
    expect(FC_CLIENT_EXPERIMENTAL).toBe(true);
  });
});
