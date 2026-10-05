import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';

import { showToast } from '@/utils/toastUtils';

import { type NotificationProvider, type PushRegistration } from './notificationProvider';

const REGISTRATION_TIMEOUT_MS = 30_000;

type RegistrationEvents = Parameters<UnifiedPushModule['subscribeDistributorMessages']>[0];

/** Type-only import: erased at compile time, so nothing native is loaded here. */
type UnifiedPushNamespace = typeof import('expo-unified-push');
type UnifiedPushNativeModule = UnifiedPushNamespace['default'];
/**
 * The native module methods (the module's `default` export) composed with the
 * helper functions re-exported at the module root.
 */
type UnifiedPushModule = UnifiedPushNativeModule &
  Pick<
    UnifiedPushNamespace,
    'subscribeDistributorMessages' | 'requestPermissions' | 'checkPermissions'
  >;

let cachedModule: UnifiedPushModule | null | undefined;

/**
 * expo-unified-push is Android-only and its JS entry point calls
 * `requireNativeModule` at import time, so a top-level import crashes on iOS
 * where the native module is never linked. The module is required lazily —
 * only on Android — and the lookup result (including failure) is cached.
 */
export const getUnifiedPushModule = (): UnifiedPushModule | null => {
  if (Platform.OS !== 'android') {
    return null;
  }
  if (cachedModule === undefined) {
    try {
      // Lazy require is deliberate: the native module is Android-only and a
      // top-level import would execute requireNativeModule() on iOS (H6).
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const namespace = require('expo-unified-push') as UnifiedPushNamespace;
      cachedModule = Object.assign(namespace.default, {
        subscribeDistributorMessages: namespace.subscribeDistributorMessages,
        requestPermissions: namespace.requestPermissions,
        checkPermissions: namespace.checkPermissions,
      });
    } catch (error) {
      console.warn('[push] expo-unified-push native module unavailable:', error);
      Sentry.addBreadcrumb({
        category: 'push',
        message: 'expo-unified-push native module failed to load',
        level: 'error',
      });
      cachedModule = null;
    }
  }
  return cachedModule;
};

const pushBreadcrumb = (message: string, level: 'warning' | 'error' = 'warning'): void => {
  Sentry.addBreadcrumb({ category: 'push', message, level });
};

// POST_NOTIFICATIONS is a runtime permission only on Android 13+; on older
// versions the library's check/request would spuriously report
// never_ask_again, so the permission step is skipped entirely below 13.
const needsRuntimePermission = (): boolean =>
  Platform.OS === 'android' && Number(Platform.Version) >= 33;

/**
 * NotificationProvider backed by UnifiedPush (UP connector distributors, e.g.
 * ntfy). The connector library also ships an embedded FCM distributor, but it
 * can never work here: this app deliberately carries no Firebase config, so
 * the embedded distributor is never selected and registration requires a real
 * distributor app to be installed.
 *
 * Registration needs the backend's VAPID public key (it becomes the webpush
 * sender identity), so it is injected rather than fetched here.
 */
export const createUnifiedPushProvider = (
  fetchVapidPublicKey: () => Promise<string | null>,
): NotificationProvider => {
  const selectDistributor = (): boolean => {
    const expoUnifiedPush = getUnifiedPushModule();
    if (!expoUnifiedPush) {
      return false;
    }
    const saved = expoUnifiedPush.getSavedDistributor();
    // The embedded ("internal") distributor is excluded on purpose — selecting
    // it would fail registration on every start (no google-services.json, by
    // design, and never add Firebase to fix UnifiedPush).
    const distributors = expoUnifiedPush.getDistributors().filter(d => !d.isInternal);
    if (saved && distributors.some(distributor => distributor.id === saved)) {
      return true;
    }
    if (distributors.length === 0) {
      if (saved) {
        // Stale selection saved by earlier builds (typically the embedded FCM
        // distributor, or an uninstalled distributor app): clear it so the
        // failure is explicit here instead of a silent error at every start.
        expoUnifiedPush.saveDistributor(null);
        pushBreadcrumb('Cleared stale UnifiedPush distributor selection');
      }
      console.warn(
        '[push] No UnifiedPush distributor app (e.g. ntfy) installed; push notifications unavailable.',
      );
      pushBreadcrumb('UnifiedPush unavailable: no distributor app installed');
      return false;
    }
    expoUnifiedPush.saveDistributor(distributors[0].id);
    return true;
  };

  const awaitRegistration = (): Promise<PushRegistration | null> =>
    new Promise(resolve => {
      const expoUnifiedPush = getUnifiedPushModule();
      if (!expoUnifiedPush) {
        resolve(null);
        return;
      }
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
          console.warn('[push] UnifiedPush registration failed:', event.data.reason);
          pushBreadcrumb(`UnifiedPush registration failed: ${event.data.reason}`);
          settle(null);
        }
        // 'unregistered' / 'message' / 'error' are handled elsewhere.
      };

      unsubscribe = expoUnifiedPush.subscribeDistributorMessages(listener);
      const vapidPublicKeyPromise = fetchVapidPublicKey();
      vapidPublicKeyPromise
        .then(vapidPublicKey => {
          if (!vapidPublicKey) {
            console.warn('[push] No VAPID public key from backend; skipping push registration.');
            pushBreadcrumb('UnifiedPush skipped: backend returned no VAPID public key');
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
              console.warn('[push] UnifiedPush registerDevice rejected:', error);
              pushBreadcrumb(
                `UnifiedPush registerDevice rejected: ${String(
                  (error as Error)?.message ?? error,
                )}`,
                'error',
              );
              settle(null);
            });
        })
        .catch((error: unknown) => {
          console.warn('[push] Could not fetch VAPID public key:', error);
          pushBreadcrumb('UnifiedPush skipped: VAPID public key fetch failed');
          settle(null);
        });
    });

  return {
    id: 'unifiedpush',
    async isAvailable() {
      try {
        return selectDistributor();
      } catch (error) {
        console.warn('[push] Distributor selection failed:', error);
        pushBreadcrumb('UnifiedPush distributor selection failed', 'error');
        return false;
      }
    },
    async acquireRegistration() {
      try {
        if (needsRuntimePermission()) {
          const { checkPermissions, requestPermissions } = getUnifiedPushModule() ?? {};
          if (checkPermissions && requestPermissions) {
            const grantedAlready = await checkPermissions();
            if (!grantedAlready) {
              const result = await requestPermissions();
              if (result !== 'granted') {
                // Transport still works, but nothing will be displayed; treat as
                // unavailable so the backend does not accumulate silent endpoints.
                const reason =
                  result === 'never_ask_again'
                    ? 'POST_NOTIFICATIONS denied permanently (never_ask_again)'
                    : 'POST_NOTIFICATIONS denied by the user';
                console.warn(`[push] ${reason}; notification registration skipped.`);
                pushBreadcrumb(reason);
                showToast({
                  message:
                    'Notifications are turned off. Enable them in system settings to receive message alerts.',
                });
                return null;
              }
            }
          }
        }
        return await awaitRegistration();
      } catch (error) {
        console.warn('[push] Registration failed:', error);
        pushBreadcrumb('UnifiedPush registration threw', 'error');
        return null;
      }
    },
    async releaseRegistration() {
      try {
        getUnifiedPushModule()?.unregisterDevice();
      } catch {
        // Best effort — the backend entry expires on its own.
      }
    },
  };
};
