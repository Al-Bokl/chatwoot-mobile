import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

/**
 * redux-persist storage that keeps the auth slice in the Keychain/Keystore-backed
 * secure storage and everything else in AsyncStorage. The auth slice carries the
 * session credentials (access token + token-auth headers); the offline
 * conversation cache is far too large for SecureStore's per-value limits, so the
 * split is done per slice key.
 *
 * redux-persist prefixes every key it asks for with `persist:` on AsyncStorage
 * (its own KEY_PREFIX). This adapter receives the raw key, so AsyncStorage
 * entries keep the stock `persist:Root/...` layout (existing installs keep
 * working), while secure entries use a dedicated prefix.
 */
const SECURE_PREFIX = 'securePersist:';
const ASYNC_PREFIX = 'persist:';
const AUTH_KEY_PATTERN = /(^|\/)auth$/;

const isAuthKey = (key: string) => AUTH_KEY_PATTERN.test(key);

export const hybridStorage = {
  async getItem(key: string): Promise<string | null> {
    if (isAuthKey(key)) {
      const secureValue = await SecureStore.getItemAsync(SECURE_PREFIX + key);
      if (secureValue !== null) {
        return secureValue;
      }
      // Fallback for a write that overflowed SecureStore's per-value limits:
      // degraded to AsyncStorage so the session survives.
      return AsyncStorage.getItem(ASYNC_PREFIX + key);
    }
    return AsyncStorage.getItem(ASYNC_PREFIX + key);
  },

  async setItem(key: string, value: string): Promise<void> {
    if (isAuthKey(key)) {
      try {
        await SecureStore.setItemAsync(SECURE_PREFIX + key, value);
        // A previous overflow fallback (or the pre-migration copy) must not
        // leave plaintext credentials behind.
        await AsyncStorage.removeItem(ASYNC_PREFIX + key);
        return;
      } catch {
        // SecureStore unavailable (device policy / value too large): degrade to
        // AsyncStorage rather than lose the session.
        await AsyncStorage.setItem(ASYNC_PREFIX + key, value);
        return;
      }
    }
    await AsyncStorage.setItem(ASYNC_PREFIX + key, value);
  },

  async removeItem(key: string): Promise<void> {
    if (isAuthKey(key)) {
      try {
        await SecureStore.deleteItemAsync(SECURE_PREFIX + key);
      } catch {
        // Nothing to clean up.
      }
    }
    await AsyncStorage.removeItem(ASYNC_PREFIX + key);
  },
};
