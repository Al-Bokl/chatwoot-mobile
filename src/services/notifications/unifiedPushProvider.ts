import expoUnifiedPush, {
  checkPermissions,
  requestPermissions,
  subscribeDistributorMessages,
} from 'expo-unified-push';
import { Platform } from 'react-native';

import { type NotificationProvider, type PushRegistration } from './notificationProvider';

const REGISTRATION_TIMEOUT_MS = 30_000;

type RegistrationEvents = Parameters<typeof subscribeDistributorMessages>[0];

// POST_NOTIFICATIONS is a runtime permission only on Android 13+; on older
// versions the library's check/request would spuriously report
// never_ask_again, so the permission step is skipped entirely below 13.
const needsRuntimePermission = (): boolean =>
  Platform.OS === 'android' && Number(Platform.Version) >= 33;

/**
 * NotificationProvider backed by UnifiedPush (UP connector distributors, plus
 * the embedded FCM fallback that ships inside the connector library — so a
 * Play-services device with no distributor app still gets push with zero
 * Firebase SDK in this app).
 *
 * Registration needs the backend's VAPID public key (it becomes the FCM/webpush
 * sender identity), so it is injected rather than fetched here.
 */
export const createUnifiedPushProvider = (
  fetchVapidPublicKey: () => Promise<string | null>,
): NotificationProvider => {
  const selectDistributor = (): boolean => {
    const saved = expoUnifiedPush.getSavedDistributor();
    if (saved) {
      return true;
    }
    const distributors = expoUnifiedPush.getDistributors();
    if (distributors.length === 0) {
      return false;
    }
    // Prefer the embedded distributor (works out of the box on Play-services
    // devices); otherwise fall back to whatever UP distributor is installed.
    const embedded = distributors.find(distributor => distributor.isInternal);
    expoUnifiedPush.saveDistributor((embedded ?? distributors[0]).id);
    return true;
  };

  const awaitRegistration = (): Promise<PushRegistration | null> =>
    new Promise(resolve => {
      let settled = false;
      let unsubscribe: () => void = () => undefined;

      const settle = (registration: PushRegistration | null) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timeout);
        unsubscribe();
        resolve(registration);
      };

      const timeout = setTimeout(() => settle(null), REGISTRATION_TIMEOUT_MS);

      const listener: RegistrationEvents = event => {
        if (event.action === 'registered') {
          settle({
            providerId: 'unifiedpush',
            subscriptionType: 'unifiedpush',
            subscriptionAttributes: {
              endpoint: event.data.url,
              // RFC8291 key material: the backend encrypts payloads against it.
              p256dh: event.data.pubKey ?? '',
              auth: event.data.auth ?? '',
              distributor: expoUnifiedPush.getSavedDistributor() ?? 'unknown',
            },
          });
        } else if (event.action === 'registrationFailed') {
          settle(null);
        }
        // 'unregistered' / 'message' / 'error' are handled elsewhere.
      };

      unsubscribe = subscribeDistributorMessages(listener);
      const vapidPublicKeyPromise = fetchVapidPublicKey();
      vapidPublicKeyPromise
        .then(vapidPublicKey => {
          if (!vapidPublicKey) {
            settle(null);
            return;
          }
          // Idempotent: safe to call again after UNREGISTERED or rotation.
          // The connector requires unpadded base64url (RFC8292 form); the
          // backend hands out the padded variant.
          const vapidUnpadded = vapidPublicKey.replace(/=+$/, '');
          expoUnifiedPush
            .registerDevice(vapidUnpadded)
            .then(() => {})
            .catch((error: unknown) => {
              console.log();
              settle(null);
            });
        })
        .catch((error: unknown) => {
          settle(null);
        });
    });

  return {
    id: 'unifiedpush',
    async isAvailable() {
      try {
        return selectDistributor();
      } catch {
        return false;
      }
    },
    async acquireRegistration() {
      try {
        if (needsRuntimePermission()) {
          const grantedAlready = await checkPermissions();
          if (!grantedAlready) {
            const result = await requestPermissions();
            if (result !== 'granted') {
              // Transport still works, but nothing will be displayed; treat as
              // unavailable so the backend does not accumulate silent endpoints.
              return null;
            }
          }
        }
        return await awaitRegistration();
      } catch {
        return null;
      }
    },
    async releaseRegistration() {
      try {
        expoUnifiedPush.unregisterDevice();
      } catch {
        // Best effort — the backend entry expires on its own.
      }
    },
  };
};
