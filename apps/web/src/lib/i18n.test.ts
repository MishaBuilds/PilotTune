import { afterEach, describe, expect, it } from 'vitest';
import {
  detectLocale,
  englishKeys,
  initialLocale,
  LOCALE_STORAGE_KEY,
  readStoredLocale,
  setLocale,
  translate,
  type LocaleStorage,
} from './i18n.js';
import { en } from './i18n/en.js';
import { ru } from './i18n/ru.js';

function memoryStorage(initial: Record<string, string> = {}): LocaleStorage & {
  values: Record<string, string>;
} {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    },
  };
}

afterEach(() => {
  setLocale('en', null);
});

describe('i18n dictionaries', () => {
  it('Russian covers every English key with a non-empty string', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const key of englishKeys()) {
      expect(ru[key].length, key).toBeGreaterThan(0);
    }
  });
});

describe('i18n locale selection', () => {
  it('detects ru* as Russian and falls back to English', () => {
    expect(detectLocale('ru')).toBe('ru');
    expect(detectLocale('ru-RU')).toBe('ru');
    expect(detectLocale('en-US')).toBe('en');
    expect(detectLocale('de-DE')).toBe('en');
    expect(detectLocale(undefined)).toBe('en');
    expect(detectLocale(null)).toBe('en');
  });

  it('prefers a stored locale and ignores an unknown stored value', () => {
    expect(initialLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: 'ru' }), 'en-US')).toBe('ru');
    expect(initialLocale(memoryStorage({ [LOCALE_STORAGE_KEY]: 'de' }), 'ru-RU')).toBe('ru');
    expect(initialLocale(memoryStorage(), 'en-GB')).toBe('en');
  });

  it('works without localStorage (private mode, blocked storage)', () => {
    expect(readStoredLocale(null)).toBeNull();
    expect(() => setLocale('ru', null)).not.toThrow();
    expect(translate('app.title')).not.toBe(en['app.title']);
    setLocale('en', null);
    const throwing: LocaleStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readStoredLocale(throwing)).toBeNull();
    expect(() => setLocale('ru', throwing)).not.toThrow();
    expect(initialLocale(throwing, 'de')).toBe('en');
  });

  it('switches en <-> ru and persists the choice', () => {
    const storage = memoryStorage();
    setLocale('ru', storage);
    expect(translate('app.mode')).toBe('Режим');
    expect(storage.values[LOCALE_STORAGE_KEY]).toBe('ru');
    setLocale('en', storage);
    expect(translate('app.mode')).toBe('Mode');
    expect(storage.values[LOCALE_STORAGE_KEY]).toBe('en');
  });

  it('interpolates parameters and keeps unknown placeholders', () => {
    expect(translate('app.importRejected', { message: 'bad JSON' }, 'en')).toContain('bad JSON');
    expect(translate('app.importRejected', {}, 'en')).toContain('{message}');
  });
});
