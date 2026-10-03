import AsyncStorage from '@react-native-async-storage/async-storage';
import { appReducer } from '@/store/reducers';
import { applyEnvBackendUrl, repairPersistedWebSocketUrl } from '@/store/settings/settingsUtils';
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';

/**
 * redux-persist migration for the root store. Exported for direct unit testing.
 *
 * v2 → v3: the conversation filter defaults moved from Me/Open to All/All, so
 * persisted stores reset just the filters (login session kept).
 *
 * v3 → v4: the auth slice moved from AsyncStorage to secure storage. redux-persist
 * re-persists the migrated state through the hybrid storage adapter, which routes
 * the auth slice to the Keychain/Keystore; here we only delete the legacy
 * plaintext copy so credentials do not remain in AsyncStorage.
 *
 * v4 → v5: the Inbox (notifications) page was removed along with its
 * `notifications`/`notificationFilter` slices. Both were persisted, so the
 * stale cache would otherwise ride along in storage forever.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const migratePersistedState = async (state: any, currentVersion: number) => {
  // If the stored version doesn't exist, return initial state
  if (!state?._persist?.version) {
    return { ...appReducer(undefined, { type: 'INIT' }) };
  }

  if (state._persist.version === 2) {
    state = applyEnvBackendUrl(
      repairPersistedWebSocketUrl({
        ...state,
        conversationFilter: { filters: defaultFilterState },
      }),
    );
  }

  if (state._persist.version === 3) {
    AsyncStorage.removeItem('persist:Root/auth').catch(() => {});
  }

  if (state._persist.version === 4) {
    const {
      notifications: _notifications,
      notificationFilter: _notificationFilter,
      ...rest
    } = state;
    state = rest;
  }

  // A payload written by a NEWER build carries an unknown schema; rehydrating it
  // unchanged (previously the >currentVersion check fell through) would silently
  // adopt fields this build can't interpret. Start fresh instead.
  if (state._persist.version > currentVersion) {
    return { ...appReducer(undefined, { type: 'INIT' }) };
  }

  // If the stored version is older than any known migration, start fresh
  if (state._persist.version < 2) {
    return { ...appReducer(undefined, { type: 'INIT' }) };
  }

  return applyEnvBackendUrl(repairPersistedWebSocketUrl(state));
};
