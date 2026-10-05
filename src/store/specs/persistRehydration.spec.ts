// The test intentionally requires modules in a controlled order (see below),
// which the import-style lint rule cannot express.
/* eslint-disable @typescript-eslint/no-require-imports */

// The real store import chain pulls the ESM-only action-cable package, which
// jest cannot parse. The socket is never exercised in this spec.
jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: { createConsumer: jest.fn() },
  Cable: jest.fn(),
}));

/**
 * End-to-end regression for the `_x`/`_y`/`_z`/`_A` device warning. Drives the
 * REAL stack — redux-persist's getStoredState → persistConfig.migrate
 * (migratePersistedState + restoreAuthFromSecureStorage) → REHYDRATE →
 * autoMergeLevel1 (which copies every inbound key without a hasOwnProperty
 * guard, so the payload must already be clean) → rootReducer — against a
 * legacy v5 blob seeded with the observed garbage keys, and proves they are
 * gone before the reducer sees them.
 */
describe('legacy persisted-state keys are stripped before the reducer', () => {
  it('rehydrates a garbage-seeded v5 blob without _x/_y/_z/_A ever reaching the state', async () => {
    // Fake timers keep the persistor's rehydrate-timeout handle out of the
    // worker, and the storage stack is promise/microtask based so it is not
    // affected by them.
    jest.useFakeTimers();
    // Fresh module registry so the seeded storage is the one the real store
    // actually reads (persistConfig is created at import time).
    jest.resetModules();
    const asyncStorage = require('@react-native-async-storage/async-storage').default;
    const { hybridStorage } = require('@/utils/persistHybridStorage');
    const { getStoredState } = require('redux-persist');
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      // 1. Seed the exact legacy blob shape observed on the device.
      const blob = {
        settings: JSON.stringify({ installationUrl: 'https://chat.albokl.com' }),
        conversations: JSON.stringify({ ids: [7], entities: { 7: { id: 7 } } }),
        _persist: JSON.stringify({ version: 5, rehydrated: false }),
        _x: JSON.stringify({ junk: true }),
        _y: JSON.stringify([1, 2]),
        _z: JSON.stringify('junk'),
        _A: JSON.stringify(null),
      };
      await asyncStorage.setItem('persist:persist:Root', JSON.stringify(blob));

      // 2. Differential proof: the garbage DOES enter the pipeline — the real
      // getStoredState returns it, so the migrate filter is what removes it.
      const stored = await getStoredState({ key: 'Root', storage: hybridStorage });
      expect(stored._x).toEqual({ junk: true });
      expect(stored._z).toEqual('junk');

      // 3. Boot the REAL store + persistor against the seeded storage.
      const { store, persistor } = require('../index');

      // 4. Wait for rehydration to complete (advancing the fake clock lets the
      // poll timer fire while flushing the rehydrate promise chain).
      await new Promise<void>((resolve, reject) => {
        const startedAt = Date.now();
        const tick = async (): Promise<void> => {
          const state = store.getState() as { _persist?: { rehydrated?: boolean } };
          if (state?._persist?.rehydrated) return resolve();
          if (Date.now() - startedAt > 5000) {
            return reject(new Error('rehydration did not complete within 5s'));
          }
          await jest.advanceTimersByTimeAsync(10);
          return tick();
        };
        return tick();
      });

      // 5. The garbage keys never reached the state tree…
      const state = store.getState() as Record<string, unknown>;
      expect(state._x).toBeUndefined();
      expect(state._y).toBeUndefined();
      expect(state._z).toBeUndefined();
      expect(state._A).toBeUndefined();
      // …and valid persisted slices survived.
      expect((state.settings as { installationUrl: string }).installationUrl).toBe(
        'https://chat.albokl.com',
      );
      expect((state.conversations as { ids: number[] }).ids).toEqual([7]);

      // 6. combineReducers never emitted its "Unexpected keys" warning while
      // processing the rehydrated state.
      const unexpectedWarnings = consoleError.mock.calls.filter(args =>
        args.some(arg => typeof arg === 'string' && arg.includes('Unexpected keys')),
      );
      expect(unexpectedWarnings).toEqual([]);

      // 7. The first write-back persists the cleaned state: the garbage keys
      // are gone from storage as well, so no later boot can see them either.
      store.dispatch({ type: 'specs/noop' });
      await persistor.flush();
      const written = JSON.parse((await asyncStorage.getItem('persist:persist:Root')) as string);
      expect(written._x).toBeUndefined();
      expect(written._y).toBeUndefined();
      expect(written._z).toBeUndefined();
      expect(written._A).toBeUndefined();
      expect(written.settings).toBeDefined();
    } finally {
      consoleError.mockRestore();
      jest.useRealTimers();
    }
  });

  it('migrate hook resolves to the full migrated slices + restored auth, never the inner promise (device regression)', async () => {
    // Regression for the device-only `Unexpected keys "_x", "_y", "_z", "_A"`
    // warning: the persist migrate hook used to pass `migratePersistedState`'s
    // PROMISE into `restoreAuthFromSecureStorage`, which spread it into the
    // payload. On the core-js runtime the polyfilled promise instance carries
    // own enumerable internal fields that then landed in the state tree; native
    // promises (jest) spread clean, which is why the earlier e2e spec above
    // could not catch it. Driving the exported hook directly with the junk
    // blob and asserting the owned slices survive fails on the old code.
    const blob = {
      settings: { installationUrl: 'https://chat.albokl.com' },
      conversations: { ids: [7], entities: { 7: { id: 7 } } },
      _persist: { version: 5, rehydrated: false },
      _x: { junk: true },
      _y: [1, 2],
      _z: 'junk',
      _A: null,
    };

    const { migratePersistedStateAndRestoreAuth } = require('../index');
    const migrated = (await migratePersistedStateAndRestoreAuth(blob, 5)) as Record<
      string,
      unknown
    >;

    // No exotic keys (promise internals or legacy garbage) survive.
    expect(Object.keys(migrated)).toEqual(expect.not.arrayContaining(['_x', '_y', '_z', '_A']));
    // The migrated slices are present at the TOP level, not nested under a
    // leaked promise-internal key.
    expect((migrated.settings as { installationUrl: string }).installationUrl).toBe(
      'https://chat.albokl.com',
    );
    expect((migrated.conversations as { ids: number[] }).ids).toEqual([7]);
  });
});
