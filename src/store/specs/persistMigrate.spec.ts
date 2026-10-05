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

  it('versions older than v2 start fresh', async () => {
    const result = await migratePersistedState(baseState(1), 5);

    expect(result).toEqual(appReducer(undefined, { type: 'INIT' }));
  });
});
