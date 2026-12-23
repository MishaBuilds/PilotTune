import { REASON_CODES } from '@pilottune/tuner-rules';
import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from './i18n.js';
import { reasonCard, REASON_RISK } from './reason-codes.js';

afterEach(() => {
  setLocale('en', null);
});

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

  it('has no extra risks beyond the reason code union', () => {
    expect(Object.keys(REASON_RISK).sort()).toEqual([...REASON_CODES].sort());
  });

  it('returns Russian cards without changing the risk level', () => {
    setLocale('ru', null);
    const card = reasonCard('SAME_SESSION_MISMATCH');
    expect(card.title).toBe('Бэкап и лог не совпадают');
    expect(card.risk).toBe('high');
  });
});
