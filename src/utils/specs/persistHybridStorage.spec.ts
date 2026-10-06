/* eslint-disable @typescript-eslint/no-require-imports */

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    setItem: jest.fn(),
    getItem: jest.fn(),
    removeItem: jest.fn(),
  },
}));

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn().mockResolvedValue(undefined),
  getItemAsync: jest.fn().mockResolvedValue(null),
  deleteItemAsync: jest.fn().mockResolvedValue(undefined),
}));

/**
 * Unit coverage for the hybrid persist adapter's write-amplification guard.
 *
 * redux-persist re-schedules the whole `Root` blob on every dispatched action
 * that changes any reducer, even when the ephemeral-slice transform makes the
 * serialized payload byte-identical to the last write. The adapter therefore
 * keeps a per-key memo (lastWrittenValues) of the last SUCCESSFULLY persisted
 * string inside the throttled write path, and skips the physical AsyncStorage
 * write on a match. These specs pin the contract that makes that skip safe:
 *
 *  - the skip only fires for values already durable on disk (memo advances
 *    strictly after a successful setItem);
 *  - every destructive path (removeItem — which is what redux-persist PURGE
 *    funnels through) kills the memo, so a logout/purge can never be followed
 *    by a swallowed rewrite of an identical payload;
 *  - reads never consult the memo;
 *  - the auth (SecureStore) path is completely untouched by the memo;
 *  - a superseded or flushed pending write still settles its caller's promise
 *    (previously the only resolve lived in the throttle timer callback).
 *
 * jest.resetModules() gives each test a fresh adapter instance, i.e. fresh
 * module-level memo / lastWriteAt / pending state; re-requiring the mocked
 * dependencies in beforeEach yields the SAME instances the fresh adapter
 * resolves, so call-count assertions are per-test.
 */
describe('persistHybridStorage identical-write skip', () => {
  const KEY = 'Root/conversations';
  const PREFIXED = 'persist:Root/conversations';

  let hybridStorage: (typeof import('@/utils/persistHybridStorage'))['hybridStorage'];
  let flushPendingCacheWrites: () => Promise<void>;
  let asyncStorage: { setItem: jest.Mock; getItem: jest.Mock; removeItem: jest.Mock };
  let secureStore: { setItemAsync: jest.Mock; getItemAsync: jest.Mock; deleteItemAsync: jest.Mock };
  let sentry: { captureException: jest.Mock };

  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
    // Date is not faked, so a fresh key (empty lastWriteAt) always takes the
    // IMMEDIATE (non-throttled) path on its first setItem, and any same-window
    // follow-up takes the throttled one, whose timer only fires via
    // advanceTimersByTimeAsync below. NEVER await a throttled setItem before
    // firing that timer — its promise cannot settle until then.
    asyncStorage = require('@react-native-async-storage/async-storage').default;
    secureStore = require('expo-secure-store');
    sentry = require('@sentry/react-native');
    const module = require('@/utils/persistHybridStorage');
    hybridStorage = module.hybridStorage;
    flushPendingCacheWrites = module.flushPendingCacheWrites;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('(a) writes a first value, then skips byte-identical rewrites entirely', async () => {
    await hybridStorage.setItem(KEY, 'v1');
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(1);
    expect(asyncStorage.setItem).toHaveBeenCalledWith(PREFIXED, 'v1');

    // Inside the throttle window the rewrite is parked as pending; firing the
    // timer must resolve it via the memo WITHOUT touching SQLite again.
    const rewrite = hybridStorage.setItem(KEY, 'v1');
    await jest.advanceTimersByTimeAsync(2000);
    await rewrite;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(1);
  });

  it('(b) writes a changed value once per throttle window', async () => {
    await hybridStorage.setItem(KEY, 'v1');
    const changed = hybridStorage.setItem(KEY, 'v2');
    await jest.advanceTimersByTimeAsync(2000);
    await changed;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
    expect(asyncStorage.setItem).toHaveBeenLastCalledWith(PREFIXED, 'v2');

    // v2 is now the durable memo value: identical rewrites stay skipped.
    const rewrite = hybridStorage.setItem(KEY, 'v2');
    await jest.advanceTimersByTimeAsync(2000);
    await rewrite;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
  });

  it('(c) removeItem invalidates the memo — the same string hits disk again', async () => {
    await hybridStorage.setItem(KEY, 'v1');
    await hybridStorage.removeItem(KEY);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith(PREFIXED);

    // Identical to the pre-removal payload: a stale memo would swallow this,
    // which is exactly what must never happen after a logout/purge.
    const reSet = hybridStorage.setItem(KEY, 'v1');
    await jest.advanceTimersByTimeAsync(2000);
    await reSet;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
  });

  it('(d) purge-style removal (removeItem per key) clears only the purged key', async () => {
    // redux-persist's purgeStoredState removes each key via storage.removeItem.
    await hybridStorage.setItem('Root/a', 'va');
    await hybridStorage.setItem('Root/b', 'vb');
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);

    await hybridStorage.removeItem('Root/a');

    // Purged key: identical payload must be written again (memo cleared)…
    const purged = hybridStorage.setItem('Root/a', 'va');
    await jest.advanceTimersByTimeAsync(2000);
    await purged;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(3);

    // …while the untouched key keeps its memo and stays skipped.
    const untouched = hybridStorage.setItem('Root/b', 'vb');
    await jest.advanceTimersByTimeAsync(2000);
    await untouched;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(3);
    expect(asyncStorage.removeItem).toHaveBeenCalledTimes(1);
  });

  it('(e) a failed write leaves the memo untouched, so the same value retries', async () => {
    asyncStorage.setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(hybridStorage.setItem(KEY, 'v1')).rejects.toThrow('disk full');
    expect(sentry.captureException).toHaveBeenCalledTimes(1);

    // The memo only advances after a successful setItem, so the identical
    // value must physically retry (the failure also leaves lastWriteAt
    // untouched). Advance first — the retry may take the throttled path.
    const retry = hybridStorage.setItem(KEY, 'v1');
    await jest.advanceTimersByTimeAsync(2000);
    await retry;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
    expect(asyncStorage.setItem).toHaveBeenLastCalledWith(PREFIXED, 'v1');
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('(f) flush forces the pending write out past the throttle window', async () => {
    await hybridStorage.setItem(KEY, 'v1');
    const pending = hybridStorage.setItem(KEY, 'v2'); // parked, timer NOT fired

    await flushPendingCacheWrites();
    await pending; // settles against the forced write, not a hung timer
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
    expect(asyncStorage.setItem).toHaveBeenLastCalledWith(PREFIXED, 'v2');

    // The forced write advanced the memo → identical rewrites stay skipped.
    const rewrite = hybridStorage.setItem(KEY, 'v2');
    await jest.advanceTimersByTimeAsync(2000);
    await rewrite;
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(2);
  });

  it('flush with nothing pending resolves cleanly', async () => {
    await expect(flushPendingCacheWrites()).resolves.toBeUndefined();
    expect(asyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('removeItem cancels a pending throttled write (removed data never resurrects)', async () => {
    await hybridStorage.setItem(KEY, 'v1');
    const pending = hybridStorage.setItem(KEY, 'v2'); // parked inside the window

    await hybridStorage.removeItem(KEY);
    await jest.advanceTimersByTimeAsync(5000);

    // The superseded v2 must never land after the removal — and the caller's
    // promise must settle (it resolves through the per-key write chain) instead
    // of hanging in the cleared timer callback.
    expect(asyncStorage.setItem).toHaveBeenCalledTimes(1);
    expect(asyncStorage.removeItem).toHaveBeenCalledWith(PREFIXED);
    await expect(pending).resolves.toBeUndefined();
  });

  it('auth key path is untouched by the memo (SecureStore every time)', async () => {
    const AUTH_KEY = 'Root/auth';
    await hybridStorage.setItem(AUTH_KEY, '{"user":1}');
    await hybridStorage.setItem(AUTH_KEY, '{"user":1}');
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(2);
    expect(asyncStorage.setItem).not.toHaveBeenCalled();

    // Logout → remove; a re-login writing the identical payload must not be
    // swallowed (auth never carries a memo entry in the first place).
    await hybridStorage.removeItem(AUTH_KEY);
    await hybridStorage.setItem(AUTH_KEY, '{"user":1}');
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(3);
    expect(secureStore.deleteItemAsync).toHaveBeenCalled();
  });

  it('reads never consult the memo', async () => {
    await hybridStorage.setItem(KEY, 'v1'); // memo now holds v1
    asyncStorage.getItem.mockResolvedValue('external-newer-value');

    await expect(hybridStorage.getItem(KEY)).resolves.toBe('external-newer-value');
    expect(asyncStorage.getItem).toHaveBeenCalledWith(PREFIXED);
  });
});
