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

  it('versions older than v2 start fresh', async () => {
    const result = await migratePersistedState(baseState(1), 5);

    expect(result).toEqual(appReducer(undefined, { type: 'INIT' }));
  });
});
