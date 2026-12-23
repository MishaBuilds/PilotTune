/**
 * Zero-dependency i18n for the web app. English is the source dictionary and
 * `MessageKey` is derived from it, so a missing Russian key fails typecheck.
 *
 * The active locale is a module-level ref shared by every panel. It persists in
 * `localStorage` when available (private mode or a blocked store is ignored)
 * and falls back to `navigator.language` on the first visit.
 */
import { computed, ref, type ComputedRef } from 'vue';
import { en, type MessageKey } from './i18n/en';
import { ru } from './i18n/ru';

export type Locale = 'en' | 'ru';
export type { MessageKey } from './i18n/en';
export type MessageParams = Record<string, string | number>;

export const LOCALES: readonly Locale[] = ['en', 'ru'];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_STORAGE_KEY = 'pilottune.locale';

const DICTIONARIES: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { en, ru };

/** Only the two storage calls i18n needs; injectable for tests. */
export type LocaleStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'ru';
}

/** `ru*` (ru, ru-RU, ...) maps to Russian; everything else falls back to English. */
export function detectLocale(language: string | null | undefined): Locale {
  return typeof language === 'string' && /^ru/i.test(language) ? 'ru' : 'en';
}

/** localStorage can throw (private mode, disabled cookies); never crash for it. */
export function safeLocalStorage(): LocaleStorage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readStoredLocale(storage: LocaleStorage | null): Locale | null {
  if (storage === null) return null;
  try {
    const value = storage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

export function initialLocale(
  storage: LocaleStorage | null = safeLocalStorage(),
  navigatorLanguage: string | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator.language,
): Locale {
  return readStoredLocale(storage) ?? detectLocale(navigatorLanguage);
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

const locale = ref<Locale>(initialLocale());
applyDocumentLang(locale.value);

/** Translate a key in the current locale (English is the fallback). */
export function translate(
  key: MessageKey,
  params?: MessageParams,
  current: Locale = locale.value,
): string {
  const template = DICTIONARIES[current][key] ?? en[key];
  if (params === undefined) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Set and persist the locale, then mirror it onto `<html lang>`. */
export function setLocale(next: Locale, storage: LocaleStorage | null = safeLocalStorage()): void {
  locale.value = isLocale(next) ? next : DEFAULT_LOCALE;
  if (storage !== null) {
    try {
      storage.setItem(LOCALE_STORAGE_KEY, locale.value);
    } catch {
      // Private mode: the choice lasts for this session only.
    }
  }
  applyDocumentLang(locale.value);
}

export function toggleLocale(storage: LocaleStorage | null = safeLocalStorage()): void {
  setLocale(locale.value === 'en' ? 'ru' : 'en', storage);
}

/** Reactive translation handle for components and templates. */
export function useI18n(): {
  locale: ComputedRef<Locale>;
  t: (key: MessageKey, params?: MessageParams) => string;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
} {
  const t = (key: MessageKey, params?: MessageParams): string => translate(key, params);
  return {
    locale: computed(() => locale.value),
    t,
    setLocale: (next: Locale) => setLocale(next),
    toggleLocale: () => toggleLocale(),
  };
}

/** Test hook: keys currently defined in the English source dictionary. */
export function englishKeys(): readonly MessageKey[] {
  return Object.keys(en) as MessageKey[];
}
