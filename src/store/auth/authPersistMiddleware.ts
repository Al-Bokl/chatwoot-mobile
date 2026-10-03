import { Middleware } from '@reduxjs/toolkit';

import { hybridStorage } from '@/utils/persistHybridStorage';
import type { AuthState } from '@/store/auth/authSlice';

/**
 * The root persist payload excludes the auth slice (partialize in store/index.ts)
 * so multi-megabyte cache writes never carry credentials and AsyncStorage keeps no
 * plaintext copy of them. This middleware mirrors every auth change to secure
 * storage under the `Root/auth` key (routed to Keychain/Keystore by the hybrid
 * storage adapter), and the persist migrate hook restores it on boot.
 *
 * The restore deliberately happens inside migrate (not an app-start effect) so the
 * session is present in the very first rehydrated state — no logged-out flash
 * between PersistGate resolution and an async SecureStore read.
 */

const AUTH_STORAGE_KEY = 'Root/auth';
const AUTH_WRITE_DEBOUNCE_MS = 500;

let writeTimer: ReturnType<typeof setTimeout> | null = null;
let lastPersistedAuth: AuthState | unknown = null;

const serializeAuth = (auth: AuthState): string => JSON.stringify(auth);

const writeAuth = (auth: AuthState): void => {
  void hybridStorage.setItem(AUTH_STORAGE_KEY, serializeAuth(auth));
};

const removeAuth = (): void => {
  void hybridStorage.removeItem(AUTH_STORAGE_KEY);
};

export const authPersistMiddleware: Middleware = api => next => {
  // Initialized on the first dispatch; equal-reference checks mean the rehydrated
  // auth object (injected by migrate) is written to secure storage exactly once.
  let previousAuth: AuthState | unknown = null;
  let initialized = false;

  return (action: unknown) => {
    const result = next(action);
    const state = api.getState() as { auth: AuthState };
    if (!initialized) {
      initialized = true;
      previousAuth = state.auth;
      lastPersistedAuth = state.auth;
      if (state.auth?.user) {
        writeAuth(state.auth);
      }
      return result;
    }
    if (state.auth === previousAuth) {
      return result;
    }
    previousAuth = state.auth;
    if (!state.auth?.user) {
      if (writeTimer) {
        clearTimeout(writeTimer);
        writeTimer = null;
      }
      if (lastPersistedAuth !== null) {
        lastPersistedAuth = null;
        removeAuth();
      }
      return result;
    }
    if (writeTimer) {
      clearTimeout(writeTimer);
    }
    writeTimer = setTimeout(() => {
      writeTimer = null;
      lastPersistedAuth = state.auth;
      writeAuth(state.auth);
    }, AUTH_WRITE_DEBOUNCE_MS);
    return result;
  };
};

/**
 * Restores the auth slice from secure storage inside the persist migrate hook.
 * Returns the state untouched when it already carries a session (pre-upgrade
 * payloads keep auth inline; the first re-persist drops the plaintext copy).
 */
export const restoreAuthFromSecureStorage = async (state: Record<string, unknown> | undefined) => {
  if (!state || (state as { auth?: { user?: unknown } }).auth?.user) {
    return state;
  }
  try {
    const stored = await hybridStorage.getItem(AUTH_STORAGE_KEY);
    if (stored) {
      return { ...state, auth: JSON.parse(stored) };
    }
  } catch {
    // Corrupted secure payload: fall through to the (logged-out) migrated state.
  }
  return state;
};
