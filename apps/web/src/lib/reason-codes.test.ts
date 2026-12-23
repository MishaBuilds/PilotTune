import { REASON_CODES } from '@pilottune/tuner-rules';
import { describe, expect, it } from 'vitest';
import { REASON_CARDS, reasonCard } from './reason-codes.js';

describe('reason code cards', () => {
  it('describes every reason code exported by tuner-rules', () => {
    for (const code of REASON_CODES) {
      const card = reasonCard(code);
      expect(card, code).toBeDefined();
      expect(card.title.length, code).toBeGreaterThan(0);
      expect(card.why.length, code).toBeGreaterThan(0);
      expect(['low', 'medium', 'high'], code).toContain(card.risk);
    }
  });

  it('has no extra cards beyond the reason code union', () => {
    expect(Object.keys(REASON_CARDS).sort()).toEqual([...REASON_CODES].sort());
  });
});
