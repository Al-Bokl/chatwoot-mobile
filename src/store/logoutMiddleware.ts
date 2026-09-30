import { AnyAction, Middleware } from '@reduxjs/toolkit';
import actionCableConnector from '@/utils/actionCable';

/**
 * Deterministic Action Cable teardown on logout. Both logout paths — the
 * Settings logout button and the API 401 interceptor — dispatch the same
 * `auth/logout` action, so the cleanup runs here exactly once, before any
 * component unmount timing can interfere (AppTabs unmounts on logout, which is
 * why an effect keyed on pubSubToken could never guarantee this).
 *
 * `disconnect()` is idempotent: with no active connector it is a no-op, and
 * re-login goes through `init()`, which tears down any previous connector
 * before opening the new one.
 */
export const logoutMiddleware: Middleware = () => next => action => {
  if ((action as AnyAction)?.type === 'auth/logout') {
    actionCableConnector.disconnect();
  }
  return next(action);
};
