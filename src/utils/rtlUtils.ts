import { I18nManager, NativeModules } from 'react-native';

/**
 * Single source of truth for layout direction. The application language — not
 * the device language — controls direction: `ar` → RTL, everything else → LTR.
 * Add a language code here to make it RTL.
 */
const RTL_LANGUAGE_CODES = ['ar'];

export const isRTLLocale = (locale?: string): boolean => {
  if (!locale) return false;
  const languageCode = locale.split(/[-_]/)[0].toLowerCase();
  return RTL_LANGUAGE_CODES.includes(languageCode);
};

type I18nManagerNativeModule = {
  localeIdentifier?: string;
  getConstants?: () => { localeIdentifier?: string };
};

const i18nManagerModule = NativeModules.I18nManager as I18nManagerNativeModule | undefined;

/**
 * Device locale for first-launch language detection. `localeIdentifier` is a
 * legacy-module constant, so read it through getConstants() (new architecture)
 * with a direct-property fallback; `en` keeps the historical default when the
 * native module is unavailable.
 */
export const getDeviceLocale = (): string =>
  i18nManagerModule?.getConstants?.().localeIdentifier ??
  i18nManagerModule?.localeIdentifier ??
  'en';

/**
 * Align the native layer (react-native-screens transitions, system behaviors)
 * with the app language. React Native applies forceRTL on the NEXT launch; the
 * in-session direction is handled by the root `direction` style, so no reload
 * is needed. Idempotent: only called when the applied direction differs, which
 * makes boot-time sync loop-free.
 */
export const syncNativeDirection = (isRTL: boolean) => {
  I18nManager.allowRTL(true);
  if (I18nManager.isRTL !== isRTL) {
    I18nManager.forceRTL(isRTL);
  }
};
