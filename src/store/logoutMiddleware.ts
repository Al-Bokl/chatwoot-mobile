import { AnyAction, Middleware } from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import actionCableConnector from '@/utils/actionCable';
import { teardownPushNotifications } from '@/services/notifications/pushBootstrap';
import { flushPendingCacheWrites } from '@/utils/persistHybridStorage';
import { AuthService } from '@/store/auth/authService';
import { PENDING_DEEP_LINK_KEY } from '@/constants';

/**
 * Deterministic session teardown on logout. Both logout paths — the Settings
 * logout button and the API 401 interceptor — dispatch the same `auth/logout`
 * action, so the cleanup runs here exactly once, before any component unmount
 * timing can interfere (AppTabs unmounts on logout, which is why an effect
 * keyed on pubSubToken could never guarantee this).
 *
 * Push deregistration and the server-side token revocation are fire-and-forget:
 * they must never block or break logout. The credentials are snapshotted via
 * `api.getState()` BEFORE `next(action)` runs the logout reducers (which clear
 * them) and handed to both calls, whose requests must therefore be
 * self-contained.
 *
 * `disconnect()` is idempotent: with no active connector it is a no-op, and
 * re-login goes through `init()`, which tears down any previous connector
 * before opening the new one.
 *
 * The queued logged-out deep link (PENDING_DEEP_LINK_KEY) is cleared here too:
 * logout is the deterministic teardown path, and a link queued under the
 * previous session must not replay into the next one. Like the revocation it
 * is fire-and-forget — a failed clear must never break logout (the flush side
 * additionally drops entries older than its staleness window, see
 * deepLinkQueue).
 */
export const logoutMiddleware: Middleware = api => next => action => {
  if ((action as AnyAction)?.type === 'auth/logout') {
    const state = api.getState() as {
      auth?: { headers?: Record<string, string> | null };
      settings?: { installationUrl?: string | null };
    };
    // Push any throttled cache write to disk BEFORE the reset overwrites the
    // reducer state, so the offline cache isn't lost to the write throttle.
    void flushPendingCacheWrites();
    const credentials = {
      authHeaders: state.auth?.headers ?? null,
      installationUrl: state.settings?.installationUrl ?? null,
    };
    teardownPushNotifications(credentials);
    // Revoke the devise_token_auth session server-side so a "logged out"
    // device no longer holds a live token (web does the same via Auth.logout).
    AuthService.signOutWithCredentials(credentials).catch(() => {});
    actionCableConnector.disconnect();
    // Drop any conversation link queued while logged out so it cannot replay
    // into the next session (it would surface the previous user's
    // conversation, or a long-stale intent).
    void AsyncStorage.removeItem(PENDING_DEEP_LINK_KEY).catch(() => {});
  }
  return next(action);
};
