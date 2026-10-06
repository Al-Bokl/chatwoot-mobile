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
 *
 * redux-persist schedules a save of the whole `Root` key on EVERY dispatched
 * action that changes any reducer — including ephemeral slices (auth header
 * rotation, connection flips, typing) that the transform strips at serialize
 * time. The resulting payload is then often byte-identical to the last write,
 * yet the raw cost is a full re-serialize plus a throttled SQLite write. To
 * absorb the leftover writes, the throttled path keeps a per-key memo of the
 * last SUCCESSFULLY persisted string and skips AsyncStorage entirely when the
 * pending payload matches it (see writeCacheNow). Reads never consult the memo,
 * so getItem behavior is unchanged.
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
  { value: string; timer: ReturnType<typeof setTimeout>; resolve: (value: Promise<void>) => void }
>();
const lastWriteAt = new Map<string, number>();
// Per-key memo of the last string successfully persisted to AsyncStorage. Only
// writeCacheNow ever writes entries here, and that function is reachable only
// from the NON-auth throttle branch — auth keys ('Root/auth') can therefore
// never carry a memo entry, which is why the auth branch's AsyncStorage
// fallback write/remove needs no memo handling. Invariant: memo.get(key) === v
// implies AsyncStorage holds exactly `persist:key = v` (the entry is advanced
// only after setItem resolves), so a memo hit can skip the physical write
// without ever making stored data stale.
const lastWrittenValues = new Map<string, string>();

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
    // The cleared timer callback held the caller's only resolve; settle it
    // through the per-key write chain so an awaited setItem neither hangs
    // forever nor resolves before every operation already queued ahead of the
    // cancellation has landed. (The caller's own value is moot here — it was
    // superseded by a newer write or dropped for a removeItem.)
    pending.resolve(enqueueWrite(key, async () => {}));
  }
};

const writeCacheNow = (key: string, value: string): Promise<void> =>
  enqueueWrite(key, async () => {
    cancelPendingCacheWrite(key);
    // Identical-write skip. The comparison runs INSIDE the per-key write chain,
    // not synchronously in setItem: the chain serializes it against every other
    // queued operation on the key, so a synchronous-verdict reordering race (a
    // later identical setItem overtaking an older queued write of a DIFFERENT
    // value, or a removeItem, and being wrongly swallowed) cannot happen. A
    // memo hit means the exact same bytes are already durable, so the write is
    // skipped entirely — lastWriteAt is intentionally left alone so the
    // throttle window stays anchored to the last real write.
    if (lastWrittenValues.get(key) === value) {
      return;
    }
    try {
      await AsyncStorage.setItem(ASYNC_PREFIX + key, value);
      // Both markers advance only AFTER the write is accepted: a failed write
      // (thrown below) leaves the memo untouched, so the next setItem of the
      // same string still retries, and lastWriteAt keeps the throttle anchored
      // to writes that actually landed.
      lastWriteAt.set(key, Date.now());
      lastWrittenValues.set(key, value);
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
      // `resolve` is also kept in the pending entry so a supersede (newer
      // value) or a flush can settle this promise instead of orphaning it in
      // the cleared timer callback.
      pendingCacheWrites.set(key, { value, timer, resolve });
    });
  },

  async removeItem(key: string): Promise<void> {
    cancelPendingCacheWrite(key);
    // Kill the memo with the data. Every destructive path funnels here —
    // redux-persist PURGE (purgeStoredState) and REHYDRATE-time key removals all
    // call storage.removeItem — so after a logout or purge, re-persisting the
    // SAME serialized payload (fresh session that serializes identically) must
    // hit disk again instead of being swallowed by a stale "already persisted"
    // verdict. Clearing synchronously (before the chained removal runs) is the
    // safe direction: a setItem arriving in between sees no memo and writes —
    // at worst one redundant write, never a lost one.
    lastWrittenValues.delete(key);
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
 *
 * A pending entry whose string equals lastWrittenValues (writeCacheNow's memo)
 * is dropped as a genuine no-op: the memo only holds values already accepted by
 * AsyncStorage, so there is nothing left to force. Flushes of genuinely new
 * values bypass the throttle timer entirely, and the previously-pending
 * setItem caller (whose resolve lived in the cleared timer callback) is settled
 * against the forced write, so awaiting it tracks what actually hit disk.
 */
export const flushPendingCacheWrites = (): Promise<void> => {
  const pending = [...pendingCacheWrites.entries()];
  pending.forEach(([key, entry]) => {
    clearTimeout(entry.timer);
    pendingCacheWrites.delete(key);
  });
  const forcedWrites = pending.map(([key, entry]) => {
    const write = writeCacheNow(key, entry.value);
    entry.resolve(write);
    return write;
  });
  // Individual write failures are already reported to Sentry inside
  // writeCacheNow; flushing must stay resolve-always so callers (AppState,
  // logout) can't produce unhandled rejections.
  return Promise.allSettled(forcedWrites).then(() =>
    Promise.allSettled([...writeChains.values()]).then(() => undefined),
  );
};
