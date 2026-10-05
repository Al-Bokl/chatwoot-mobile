import { apiService } from '@/services/APIService';
import { getStore } from '@/store/storeAccessor';
import { getOrCreateDeviceId } from '@/utils/deviceIdentity';
import { Platform } from 'react-native';
// Type-only import: erased at compile time, so nothing native loads on iOS.
import type { CallbackData } from 'expo-unified-push';

import {
  notificationRegistrationService,
  type DeregistrationContext,
} from './NotificationRegistrationService';
import { createUnifiedPushProvider, getUnifiedPushModule } from './unifiedPushProvider';

// Rollout gate: the null provider stays the default until this is explicitly
// enabled (dev builds first, then internal users, then default on). Unsetting
// the variable is the complete rollback.
const PUSH_ENABLED = process.env.EXPO_PUBLIC_UNIFIEDPUSH_ENABLED === 'true';

const isLoggedIn = (): boolean => Boolean(getStore().getState().auth.user);

const fetchVapidPublicKey = async (): Promise<string | null> => {
  const response = await apiService.get<{ vapid_public_key: string }>('notification_subscriptions');
  return response.data.vapid_public_key ?? null;
};

/**
 * Persistent distributor-event handling, alive while the flag is on (it is
 * subscribed once per process, independent of login state):
 * - `registered`: the endpoint may be fresh or rotated — re-POST the
 *   subscription while signed in (idempotent upsert on the device id). Events
 *   caused by the full registration flow are skipped there (`registerDevice`
 *   syncs them itself), so the backend gets exactly one POST per event.
 * - `unregistered`: the distributor lost our registration — full re-register.
 * - `registrationFailed`: transient backoff is handled by the next app start;
 *   the connector rotates the token natively.
 */
const handleDistributorEvent: (event: CallbackData) => void = event => {
  if (!isLoggedIn()) {
    return;
  }
  if (event.action === 'registered') {
    // The in-flight registration flow (registerDevice → acquireRegistration)
    // syncs its own `registered` events; posting here too would duplicate the
    // subscription call. Rotated endpoints arriving outside that flow are
    // still handled below.
    if (notificationRegistrationService.isAcquiringRegistration()) {
      return;
    }
    void (async () => {
      try {
        const deviceId = await getOrCreateDeviceId();
        await notificationRegistrationService.syncRegistration(
          {
            providerId: 'unifiedpush',
            subscriptionType: 'unifiedpush',
            subscriptionAttributes: {
              endpoint: event.data.url,
              p256dh: event.data.pubKey ?? '',
              auth: event.data.auth ?? '',
              distributor: 'unknown',
            },
          },
          deviceId,
        );
      } catch {
        // Push is an enhancement; a failed rotation sync retries on next event.
      }
    })();
  } else if (event.action === 'unregistered') {
    void (async () => {
      try {
        const deviceId = await getOrCreateDeviceId();
        await notificationRegistrationService.registerDevice(deviceId);
      } catch {
        // Retried on the next app start.
      }
    })();
  }
};

let initialized = false;

/**
 * Login/session-restore entry point. Safe to call repeatedly; never throws and
 * never blocks — push is an enhancement, not a requirement.
 */
export const initializePushNotifications = (): void => {
  // expo-unified-push is Android-only; its module loader is lazy so this must
  // never even subscribe on iOS.
  if (!PUSH_ENABLED || initialized || Platform.OS !== 'android') {
    return;
  }
  const expoUnifiedPush = getUnifiedPushModule();
  if (!expoUnifiedPush) {
    return;
  }
  initialized = true;

  notificationRegistrationService.setProvider(createUnifiedPushProvider(fetchVapidPublicKey));
  expoUnifiedPush.subscribeDistributorMessages(handleDistributorEvent);

  void (async () => {
    try {
      const deviceId = await getOrCreateDeviceId();
      await notificationRegistrationService.registerDevice(deviceId);
    } catch {
      // Swallowed: registration failures are non-fatal by design.
    }
  })();
};

/**
 * Logout/401 entry point. Fire-and-forget; must never block or throw.
 * `context` carries the credentials snapshotted before the logout reducers
 * cleared the auth state (see NotificationRegistrationService).
 */
export const teardownPushNotifications = (context?: DeregistrationContext): void => {
  if (!initialized) {
    return;
  }
  initialized = false;
  if (context?.installationUrl && context.authHeaders) {
    void notificationRegistrationService.unregisterDeviceWithCredentials(context);
  } else {
    void notificationRegistrationService.unregisterDevice();
  }
};
