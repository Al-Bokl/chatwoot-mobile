import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * redux-persist storage that keeps the auth slice in the Keychain/Keystore-backed
 * secure storage and everything else in AsyncStorage. The auth slice carries the
 * session credentials (access token + token-auth headers); the offline
 * conversation cache is far too large for SecureStore's per-value limits, so the
 * split is done per slice key.
 *
 * The auth key is `Root/auth` (the root persist key + the auth slice path), which
 * matches AUTH_KEY_PATTERN. The root payload itself is persisted WITHOUT the auth
 * slice (partialize in store/index.ts); a dedicated middleware mirrors auth changes
 * to this storage and the migrate hook restores them on boot.
 *
 * redux-persist prefixes every key it asks for with `persist:` on AsyncStorage
 * (its own KEY_PREFIX). This adapter receives the raw key, so AsyncStorage
 * entries keep the stock `persist:Root/...` layout (existing installs keep
 * working), while secure entries use a dedicated prefix.
 *
 * Large-cache writes are throttled (trailing edge) so a burst of dispatches —
 * presence updates, typing, per-keystroke composer changes — serializes the
 * offline cache at most once per throttle window instead of per action. Pending
 * writes are flushed on app background (see app.tsx); a crash inside the window
 * can lose a few seconds of cache updates, never credentials (auth writes bypass
 * the throttle).
 */
const SECURE_PREFIX = 'securePersist:';
const ASYNC_PREFIX = 'persist:';
const AUTH_KEY_PATTERN = /(^|\/)auth$/;
const CACHE_WRITE_THROTTLE_MS = 2000;
// expo-secure-store on Android rejects values larger than 2048 characters. The
// auth payload (user + account list + token headers) regularly exceeds that, so
// secure writes are split into fixed-size chunks under `<key>#0`, `<key>#1`, …
const SECURE_CHUNK_SIZE = 1800;
const SECURE_MAX_CHUNKS = 16;
// expo-secure-store only accepts [A-Za-z0-9._-] keys; the persist keys contain
// ':' and '/', so they are folded to a deterministic safe form.
const secureKeyFor = (key: string, chunk: number) =>
  `${SECURE_PREFIX}${key}#${chunk}`.replace(/[^A-Za-z0-9._-]/g, '_');

const isAuthKey = (key: string) => AUTH_KEY_PATTERN.test(key);

const chunkedSecureKeys = () => Array.from({ length: SECURE_MAX_CHUNKS }, (_, index) => index);

const writeSecureChunked = async (key: string, value: string) => {
  const chunks = Math.ceil(value.length / SECURE_CHUNK_SIZE);
  if (chunks > SECURE_MAX_CHUNKS) {
    throw new Error(`auth payload too large for secure storage (${value.length} chars)`);
  }
  await Promise.all(
    Array.from({ length: chunks }, (_, index) =>
      SecureStore.setItemAsync(
        secureKeyFor(key, index),
        value.slice(index * SECURE_CHUNK_SIZE, (index + 1) * SECURE_CHUNK_SIZE),
      ),
    ),
  );
};

const readSecureChunked = async (key: string): Promise<string | null> => {
  const first = await SecureStore.getItemAsync(secureKeyFor(key, 0));
  if (first === null) {
    return null;
  }
  const parts: string[] = [first];
  // Chunks beyond #0 are appended until the first missing one — writers never
  // leave holes (all chunks are written together), so a missing chunk ends the
  // value.
  for (let index = 1; index < SECURE_MAX_CHUNKS; index += 1) {
    const part = await SecureStore.getItemAsync(secureKeyFor(key, index));
    if (part === null) {
      break;
    }
    parts.push(part);
  }
  return parts.join('');
};

const deleteSecureChunked = async (key: string) => {
  await Promise.all(
    chunkedSecureKeys().map(index =>
      SecureStore.deleteItemAsync(secureKeyFor(key, index)).catch(() => {}),
    ),
  );
};

// Serialized per-key write chains so a throttled write can never overtake a
// removeItem (which would resurrect purged data on logout/purge).
const writeChains = new Map<string, Promise<void>>();
const pendingCacheWrites = new Map<
  string,
  { value: string; timer: ReturnType<typeof setTimeout> }
>();
const lastWriteAt = new Map<string, number>();

const enqueueWrite = (key: string, operation: () => Promise<void>): Promise<void> => {
  const previous = writeChains.get(key) ?? Promise.resolve();
  const next = previous.then(operation, operation);
  writeChains.set(
    key,
    next.catch(() => {}),
  );
  return next;
};

const cancelPendingCacheWrite = (key: string) => {
  const pending = pendingCacheWrites.get(key);
  if (pending) {
    clearTimeout(pending.timer);
    pendingCacheWrites.delete(key);
  }
};

const writeCacheNow = (key: string, value: string): Promise<void> =>
  enqueueWrite(key, async () => {
    cancelPendingCacheWrite(key);
    try {
      await AsyncStorage.setItem(ASYNC_PREFIX + key, value);
      lastWriteAt.set(key, Date.now());
    } catch (error) {
      // A silently dropped persist write means the offline cache quietly stops
      // surviving restarts — surface it to error tracking.
      Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
        extra: { scope: 'persistHybridStorage', key },
      });
      throw error;
    }
  });

export const hybridStorage = {
  async getItem(key: string): Promise<string | null> {
    // A pending throttled write is the newest truth for a cache key (redux-persist
    // re-reads during rehydration only, but purge/flush paths can race it).
    const pending = pendingCacheWrites.get(key);
    if (pending) {
      return pending.value;
    }
    if (isAuthKey(key)) {
      const secureValue = await readSecureChunked(key);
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
      return enqueueWrite(key, async () => {
        try {
          await writeSecureChunked(key, value);
          // A previous overflow fallback (or the pre-migration copy) must not
          // leave plaintext credentials behind.
          await AsyncStorage.removeItem(ASYNC_PREFIX + key);
        } catch {
          // SecureStore unavailable (device policy / value too large): degrade to
          // AsyncStorage rather than lose the session.
          await AsyncStorage.setItem(ASYNC_PREFIX + key, value);
        }
      });
    }
    // Throttle the (potentially multi-megabyte) offline-cache payload.
    const now = Date.now();
    const elapsed = now - (lastWriteAt.get(key) ?? 0);
    if (elapsed >= CACHE_WRITE_THROTTLE_MS) {
      return writeCacheNow(key, value);
    }
    cancelPendingCacheWrite(key);
    return new Promise<void>(resolve => {
      const timer = setTimeout(() => {
        pendingCacheWrites.delete(key);
        resolve(writeCacheNow(key, value));
      }, CACHE_WRITE_THROTTLE_MS - elapsed);
      pendingCacheWrites.set(key, { value, timer });
    });
  },

  async removeItem(key: string): Promise<void> {
    cancelPendingCacheWrite(key);
    return enqueueWrite(key, async () => {
      if (isAuthKey(key)) {
        await deleteSecureChunked(key);
      }
      await AsyncStorage.removeItem(ASYNC_PREFIX + key);
    });
  },
};

/**
 * Forces every pending throttled cache write to disk. Called when the app moves to
 * the background and before logout, so the throttle window never outlives the
 * process with unflushed state.
 */
export const flushPendingCacheWrites = (): Promise<void> => {
  const pending = [...pendingCacheWrites.entries()];
  pending.forEach(([key, entry]) => {
    clearTimeout(entry.timer);
    pendingCacheWrites.delete(key);
  });
  // Individual write failures are already reported to Sentry inside
  // writeCacheNow; flushing must stay resolve-always so callers (AppState,
  // logout) can't produce unhandled rejections.
  return Promise.allSettled(pending.map(([key, entry]) => writeCacheNow(key, entry.value))).then(
    () => Promise.allSettled([...writeChains.values()]).then(() => undefined),
  );
};
