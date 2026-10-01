import { AnyAction, Middleware } from '@reduxjs/toolkit';
import actionCableConnector from '@/utils/actionCable';
import { teardownPushNotifications } from '@/services/notifications/pushBootstrap';

/**
 * Deterministic session teardown on logout. Both logout paths — the Settings
 * logout button and the API 401 interceptor — dispatch the same `auth/logout`
 * action, so the cleanup runs here exactly once, before any component unmount
 * timing can interfere (AppTabs unmounts on logout, which is why an effect
 * keyed on pubSubToken could never guarantee this).
 *
 * Push deregistration is fire-and-forget: it must never block or break logout.
 * The credentials are snapshotted via `api.getState()` BEFORE `next(action)`
 * runs the logout reducers (which clear them) and handed to the deregistration
 * call, whose request must therefore be self-contained.
 *
 * `disconnect()` is idempotent: with no active connector it is a no-op, and
 * re-login goes through `init()`, which tears down any previous connector
 * before opening the new one.
 */
export const logoutMiddleware: Middleware = api => next => action => {
  if ((action as AnyAction)?.type === 'auth/logout') {
    const state = api.getState() as {
      auth?: { headers?: Record<string, string> | null };
      settings?: { installationUrl?: string | null };
    };
    teardownPushNotifications({
      authHeaders: state.auth?.headers ?? null,
      installationUrl: state.settings?.installationUrl ?? null,
    });
    actionCableConnector.disconnect();
  }
  return next(action);
};
