import { describe, expect, it } from 'vitest';
import {
  LOG_RETENTION_LIMITS,
  MAX_RETAINED_LOG_BATCHES,
  MAX_RETAINED_LOG_BATCH_BYTES,
} from './parse-log.js';

describe('bounded log retention limits', () => {
  it('uses finite, positive batch and byte ceilings (never Infinity)', () => {
    expect(Number.isFinite(MAX_RETAINED_LOG_BATCHES)).toBe(true);
    expect(MAX_RETAINED_LOG_BATCHES).toBeGreaterThan(0);
    expect(Number.isFinite(MAX_RETAINED_LOG_BATCH_BYTES)).toBe(true);
    expect(MAX_RETAINED_LOG_BATCH_BYTES).toBeGreaterThan(0);
    expect(LOG_RETENTION_LIMITS.maxRetainedBatches).toBe(MAX_RETAINED_LOG_BATCHES);
    expect(LOG_RETENTION_LIMITS.maxRetainedBatchBytes).toBe(MAX_RETAINED_LOG_BATCH_BYTES);
  });
});
