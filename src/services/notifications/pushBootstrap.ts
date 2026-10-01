import { subscribeDistributorMessages } from 'expo-unified-push';

import { apiService } from '@/services/APIService';
import { getStore } from '@/store/storeAccessor';
import { getOrCreateDeviceId } from '@/utils/deviceIdentity';

import {
  notificationRegistrationService,
  type DeregistrationContext,
} from './NotificationRegistrationService';
import { createUnifiedPushProvider } from './unifiedPushProvider';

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
 *   subscription while signed in (idempotent upsert on the device id).
 * - `unregistered`: the distributor lost our registration — full re-register.
 * - `registrationFailed`: transient backoff is handled by the next app start;
 *   the connector rotates the token natively.
 */
const handleDistributorEvent: Parameters<typeof subscribeDistributorMessages>[0] = event => {
  if (!isLoggedIn()) {
    return;
  }
  if (event.action === 'registered') {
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
  if (!PUSH_ENABLED || initialized) {
    return;
  }
  initialized = true;

  notificationRegistrationService.setProvider(createUnifiedPushProvider(fetchVapidPublicKey));
  subscribeDistributorMessages(handleDistributorEvent);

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
