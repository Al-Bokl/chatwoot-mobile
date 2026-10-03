import { I18n } from 'i18n-js';

import ar from './ar.json';
import en from './en.json';

const instance = new I18n({
  ar,
  en,
});

instance.locale = 'en';
instance.enableFallback = true;

/**
 * i18n-js types `t()` as its broad TranslationValue union; every call site in
 * this app renders the result as text, so the exported wrapper narrows `t` to
 * `string`. A plain wrapper object (not a cast/intersection) is required: an
 * intersection with the class type would keep the wide signature as the first
 * overload and leak `TranslationValue` into all 274 call sites.
 */
const i18n = {
  t: (key: string, options?: Record<string, unknown>): string => instance.t(key, options) as string,

  // True when the current locale (or a fallback) carries the key. i18n-js v4 has
  // no exists() API; t() returns its "[missing …] translation" sentinel for a
  // missing key, so detection is a sentinel check. Dynamic keys —
  // `SLA.STATUS.${type}` and friends — must guard before trusting t().
  exists: (key: string): boolean => !instance.t(key).includes('[missing'),

  get locale(): string {
    return instance.locale;
  },
  set locale(locale: string) {
    instance.locale = locale;
  },

  get enableFallback(): boolean {
    return instance.enableFallback;
  },
  set enableFallback(enableFallback: boolean) {
    instance.enableFallback = enableFallback;
  },
};

export default i18n;
