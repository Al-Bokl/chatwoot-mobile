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
 * Android Auto Backup (android:allowBackup="true") restores an RKStorage
 * written by an OLDER app version when the app is reinstalled — observed
 * on-device as a "ghost login" plus a one-time "Unexpected keys _x/_y/_z/_A"
 * reducer warning. Old backups predate the current `persist:persist:Root`
 * storage layout, so they can surface as:
 *
 *  - a single-prefix row `persist:Root` (pre-hybrid-adapter layout), or
 *  - ancient multi-row keys (`persist:_x`, `persist:_y`, …) sitting next to a
 *    current-format row, or
 *  - a current-format row whose version no longer matches.
 *
 * Each scenario is replayed through the REAL getStoredState → migrate hook
 * (→ real store + persistor for the end-to-end cases) and pins the contract:
 * no legacy key reaches the reducer, combineReducers never warns, an
 * unrecognizable storage starts fresh instead of crashing, and a recognizable
 * one rehydrates its valid slices with the legacy junk stripped.
 */
describe('backup-restored legacy storage shapes', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
    jest.useRealTimers();
  });

  const seedRows = async (rows: Record<string, string>): Promise<void> => {
    const asyncStorage = require('@react-native-async-storage/async-storage').default;
    for (const [key, value] of Object.entries(rows)) {
      await asyncStorage.setItem(key, value);
    }
  };

  const legacyJunkJson = {
    _x: JSON.stringify({ junk: true }),
    _y: JSON.stringify([1, 2]),
    _z: JSON.stringify('junk'),
    _A: JSON.stringify(null),
  };

  const currentFormatBlob = JSON.stringify({
    settings: JSON.stringify({ installationUrl: 'https://chat.albokl.com' }),
    conversations: JSON.stringify({ ids: [7], entities: { 7: { id: 7 } } }),
    _persist: JSON.stringify({ version: 5, rehydrated: false }),
  });

  const waitForRehydration = async (store: {
    getState: () => { _persist?: { rehydrated?: boolean } };
  }): Promise<void> => {
    const startedAt = Date.now();
    const tick = async (): Promise<void> => {
      if (store.getState()?._persist?.rehydrated) return;
      if (Date.now() - startedAt > 5000) {
        throw new Error('rehydration did not complete within 5s');
      }
      await jest.advanceTimersByTimeAsync(10);
      return tick();
    };
    await tick();
  };

  const unexpectedKeyWarnings = (): unknown[][] =>
    consoleError.mock.calls.filter((args: unknown[]) =>
      args.some(arg => typeof arg === 'string' && arg.includes('Unexpected keys')),
    );

  it('single-prefix row (persist:Root, pre-hybrid layout) is invisible; app starts fresh without warnings', async () => {
    // The pre-hybrid adapter wrote a SINGLE 'persist:' prefix, so its blob sits
    // under 'persist:Root'. redux-persist v6 getStoredState reads exactly ONE
    // key (keyPrefix + 'Root' → the adapter maps it to 'persist:persist:Root'),
    // so the old-format row is never even read — the app starts fresh.
    await seedRows({
      'persist:Root': JSON.stringify({
        settings: { installationUrl: 'https://chat.albokl.com' },
        conversations: { ids: [7], entities: { 7: { id: 7 } } },
        _persist: { version: 5, rehydrated: false },
        ...legacyJunkJson,
      }),
    });

    const { hybridStorage } = require('@/utils/persistHybridStorage');
    const { getStoredState } = require('redux-persist');
    const stored = await getStoredState({ key: 'Root', storage: hybridStorage });
    expect(stored).toBeUndefined();

    const { store, persistor } = require('../index');
    await waitForRehydration(store);

    const state = store.getState() as Record<string, unknown>;
    expect(state._x).toBeUndefined();
    expect(state._y).toBeUndefined();
    expect(state._z).toBeUndefined();
    expect(state._A).toBeUndefined();
    // Fresh start: nothing from the unreadable storage is adopted.
    expect((state.conversations as { ids: number[] }).ids).toEqual([]);
    expect(unexpectedKeyWarnings()).toEqual([]);

    store.dispatch({ type: 'specs/noop' });
    await persistor.flush();
    const asyncStorage = require('@react-native-async-storage/async-storage').default;
    const written = JSON.parse((await asyncStorage.getItem('persist:persist:Root')) as string);
    expect(written._x).toBeUndefined();
    expect(written._y).toBeUndefined();
    expect(written._z).toBeUndefined();
    expect(written._A).toBeUndefined();
    // Slices are stored serialized; _persist must carry the CURRENT version
    // (starts fresh on the single-prefix legacy row, then re-persists at the
    // current schema version — see CURRENT_VERSION in store/index.ts).
    expect(JSON.parse(written._persist).version).toBe(6);
  });

  it('ancient multi-row legacy keys next to a current-format row are ignored (e2e)', async () => {
    await seedRows({
      ...Object.entries(legacyJunkJson).reduce<Record<string, string>>((rows, [key, value]) => {
        rows[`persist:${key}`] = value;
        return rows;
      }, {}),
      'persist:persist:Root': currentFormatBlob,
    });

    const { hybridStorage } = require('@/utils/persistHybridStorage');
    const { getStoredState } = require('redux-persist');
    const stored = (await getStoredState({ key: 'Root', storage: hybridStorage })) as Record<
      string,
      unknown
    >;
    // getStoredState reads only the current-format row; the ancient rows are
    // never enumerated, so the junk never enters the pipeline at all.
    expect(stored._x).toBeUndefined();
    expect((stored.settings as { installationUrl: string }).installationUrl).toBe(
      'https://chat.albokl.com',
    );

    const { store, persistor } = require('../index');
    await waitForRehydration(store);

    const state = store.getState() as Record<string, unknown>;
    expect(state._x).toBeUndefined();
    expect(state._y).toBeUndefined();
    expect(state._z).toBeUndefined();
    expect(state._A).toBeUndefined();
    // The recognizable row still rehydrates its valid slices.
    expect((state.settings as { installationUrl: string }).installationUrl).toBe(
      'https://chat.albokl.com',
    );
    expect((state.conversations as { ids: number[] }).ids).toEqual([7]);
    expect(unexpectedKeyWarnings()).toEqual([]);

    store.dispatch({ type: 'specs/noop' });
    await persistor.flush();
    const written = JSON.parse(
      (await require('@react-native-async-storage/async-storage').default.getItem(
        'persist:persist:Root',
      )) as string,
    );
    expect(written._x).toBeUndefined();
    expect(written.settings).toBeDefined();
  });

  it('future-version blob (downgraded app) starts fresh without legacy keys', async () => {
    const blob = {
      settings: { installationUrl: 'https://chat.albokl.com' },
      conversations: { ids: [7], entities: { 7: { id: 7 } } },
      _persist: { version: 999, rehydrated: false },
      ...legacyJunkJson,
    };

    const { migratePersistedStateAndRestoreAuth } = require('../index');
    const migrated = (await migratePersistedStateAndRestoreAuth(blob, 5)) as Record<
      string,
      unknown
    >;

    expect(migrated._x).toBeUndefined();
    expect(migrated._y).toBeUndefined();
    expect(migrated._z).toBeUndefined();
    expect(migrated._A).toBeUndefined();
    // Fresh initial state: no slice from the unknown schema survives.
    expect((migrated.conversations as { ids: number[] }).ids).toEqual([]);
    expect(migrated.settings).toBeDefined();
  });
});
