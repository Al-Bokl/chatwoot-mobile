import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

const DEVICE_ID_KEY = 'unifiedpush-device-id';

/**
 * Stable per-install identifier used as the backend subscription identity.
 * Generated once, persisted in SecureStore, and rotated only by reinstall or
 * app-data clearing. It identifies a *subscription* (so the backend can upsert
 * and deregister it); it is never an authentication credential or an analytics
 * identifier.
 */
export const getOrCreateDeviceId = async (): Promise<string> => {
  const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (existing) {
    return existing;
  }
  const deviceId = Crypto.randomUUID();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId);
  return deviceId;
};
