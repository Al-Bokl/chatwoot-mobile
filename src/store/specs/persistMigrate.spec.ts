import AsyncStorage from '@react-native-async-storage/async-storage';

import { migratePersistedState } from '../persistMigrate';
import { appReducer } from '../reducers';
import { defaultFilterState } from '../conversation/conversationFilterSlice';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const baseState = (version: number): any => ({
  ...appReducer(undefined, { type: 'INIT' }),
  _persist: { version },
});

describe('persistMigrate', () => {
  it('returns initial state when no persisted version exists', async () => {
    const result = await migratePersistedState({}, 5);

    expect(result).toEqual(appReducer(undefined, { type: 'INIT' }));
  });

  it('a fresh install with no saved theme preference resolves to the light default', async () => {
    const result = await migratePersistedState(undefined, 5);

    expect(result.settings.theme).toBe('light');
  });

  it('preserves previously saved non-default theme preferences', async () => {
    const darkState = { ...baseState(5), settings: { ...baseState(5).settings, theme: 'dark' } };
    const darkResult = await migratePersistedState(darkState, 5);
    expect(darkResult.settings.theme).toBe('dark');

    const systemState = {
      ...baseState(5),
      settings: { ...baseState(5).settings, theme: 'system' },
    };
    const systemResult = await migratePersistedState(systemState, 5);
    expect(systemResult.settings.theme).toBe('system');
  });

  it('v2 → v3: resets only the conversation filters', async () => {
    const state = {
      ...baseState(2),
      conversationFilter: { filters: { sortBy: 'latest', status: 'open', assigneeType: 'me' } },
    };

    const result = await migratePersistedState(state, 3);

    expect(result.conversationFilter).toEqual({ filters: defaultFilterState });
    // The rest of the state is preserved (login session kept).
    expect(result.auth).toEqual(state.auth);
  });

  it('v3 → v4: removes the legacy plaintext auth entry from AsyncStorage', async () => {
    await AsyncStorage.setItem('persist:Root/auth', '{"accessToken":"legacy"}');

    await migratePersistedState(baseState(3), 4);
    // removeItem is fire-and-forget inside the migration; let it settle.
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(await AsyncStorage.getItem('persist:Root/auth')).toBeNull();
  });

  it('v3 → v4: keeps the session data in the migrated state', async () => {
    const state = baseState(3);

    const result = await migratePersistedState(state, 4);

    expect(result.auth).toEqual(state.auth);
    expect(result.settings).toEqual(state.settings);
  });

  it('v4 → v5: strips the removed notifications slices, keeps everything else', async () => {
    const state = {
      ...baseState(4),
      notifications: { notifications: { ids: [1], entities: { 1: { id: 1 } } }, meta: {} },
      notificationFilter: { sortOrder: 'desc' },
    };

    const result = await migratePersistedState(state, 5);

    expect(result.notifications).toBeUndefined();
    expect(result.notificationFilter).toBeUndefined();
    expect(result.auth).toEqual(state.auth);
    expect(result.settings).toEqual(state.settings);
  });

  it('v2 → v5 in one call: walks every step (filter reset + legacy auth key removal + notifications strip + stale-progress sweep)', async () => {
    // redux-persist invokes migrate ONCE with the stored version, so a store at
    // v2 upgrading straight to v5 must pass through all intermediate steps here.
    const removeItemSpy = jest.spyOn(AsyncStorage, 'removeItem');
    await AsyncStorage.setItem('persist:Root/auth', '{"accessToken":"legacy-plaintext"}');

    const state = {
      ...baseState(2),
      conversationFilter: { filters: { sortBy: 'latest', status: 'open', assigneeType: 'me' } },
      notifications: { notifications: { ids: [1], entities: { 1: { id: 1 } } }, meta: {} },
      notificationFilter: { sortOrder: 'desc' },
      _x: { garbage: true },
      conversations: {
        ids: [250],
        entities: {
          250: {
            id: 250,
            messages: [
              { id: 1, status: 'progress', createdAt: 3 },
              { id: 2, status: 'sent', createdAt: 4 },
            ],
          },
        },
      },
    };

    const result = await migratePersistedState(state, 5);
    // removeItem is fire-and-forget inside the migration; let it settle.
    await new Promise(resolve => setTimeout(resolve, 0));

    // v2 → v3 step: filters reset to the new defaults.
    expect(result.conversationFilter).toEqual({ filters: defaultFilterState });
    // v3 → v4 step: the legacy plaintext auth copy is deleted from AsyncStorage.
    expect(removeItemSpy).toHaveBeenCalledWith('persist:Root/auth');
    expect(await AsyncStorage.getItem('persist:Root/auth')).toBeNull();
    removeItemSpy.mockRestore();
    // v4 → v5 step: the removed notifications slices are stripped.
    expect(result.notifications).toBeUndefined();
    expect(result.notificationFilter).toBeUndefined();
    // The owned-keys filter still applies on the multi-hop path.
    expect(result._x).toBeUndefined();
    // Login session survives the whole walk.
    expect(result.auth).toEqual(state.auth);
    // Stale-progress sweep: the orphaned in-flight send is recoverable again,
    // while the already-delivered message is untouched.
    expect(result.conversations.entities[250].messages[0].status).toBe('failed');
    expect(result.conversations.entities[250].messages[1].status).toBe('sent');
    // redux-persist meta key survives.
    expect(result._persist).toEqual(state._persist);
  });

  it('rehydration sweep: a message persisted mid-send (progress status) comes out failed', async () => {
    const state = {
      ...baseState(5),
      conversations: {
        ids: [7],
        entities: {
          7: {
            id: 7,
            messages: [
              { id: 1, status: 'progress', createdAt: 10 },
              { id: 2, status: 'sent', createdAt: 11 },
              { id: 3, status: 'failed', createdAt: 12 },
            ],
          },
        },
      },
    };

    const result = await migratePersistedState(state, 5);

    expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      result.conversations.entities[7].messages.map((message: any) => message.status),
    ).toEqual(['failed', 'sent', 'failed']);
  });

  it('rehydration sweep is a no-op when nothing is stuck in progress (same references kept)', async () => {
    const state = {
      ...baseState(5),
      conversations: {
        ids: [7],
        entities: {
          7: { id: 7, messages: [{ id: 1, status: 'failed', createdAt: 10 }] },
        },
      },
    };

    const result = await migratePersistedState(state, 5);

    expect(result.conversations).toBe(state.conversations);
  });

  it('rehydration sweep tolerates a payload without a conversations slice', async () => {
    const result = await migratePersistedState(baseState(5), 5);

    expect(result.conversations).toBeDefined();
  });

  it('v5+: passes state through untouched (up to URL repair)', async () => {
    const state = baseState(5);

    const result = await migratePersistedState(state, 5);

    expect(result).toBe(state);
  });

  it('v5+: strips unknown top-level keys (legacy garbage) but keeps owned slices and _persist', async () => {
    const state = {
      ...baseState(5),
      _x: { garbage: true },
      _y: [1, 2, 3],
      _z: 'junk',
      _A: null,
      // A slice removed from the app (dead Dashboard feature) is stripped by the
      // owned-keys filter without needing a version bump.
      dashboardApps: { ids: [1], entities: { 1: { id: 1 } } },
      settings: { installationUrl: 'https://chat.albokl.com' },
    };

    const result = await migratePersistedState(state, 5);

    expect(result._x).toBeUndefined();
    expect(result._y).toBeUndefined();
    expect(result._z).toBeUndefined();
    expect(result._A).toBeUndefined();
    expect(result.dashboardApps).toBeUndefined();
    // Owned slices and the redux-persist meta key survive.
    expect(result.settings).toEqual(state.settings);
    expect(result._persist).toEqual(state._persist);
    expect(result.auth).toEqual(state.auth);
  });

  it('normalizes legacy sort_by in persisted filter state to last_activity_at_desc', async () => {
    const state = {
      ...baseState(6),
      conversationFilter: {
        filters: {
          ...defaultFilterState,
          sort_by: 'created_at_asc',
        },
      },
    };

    const result = await migratePersistedState(state, 6);

    expect(result.conversationFilter.filters.sort_by).toBe('last_activity_at_desc');
  });

  it('versions older than v2 start fresh', async () => {
    const result = await migratePersistedState(baseState(1), 5);

    expect(result).toEqual(appReducer(undefined, { type: 'INIT' }));
  });
});
