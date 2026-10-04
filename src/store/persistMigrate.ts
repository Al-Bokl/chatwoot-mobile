import AsyncStorage from '@react-native-async-storage/async-storage';
import { appReducer } from '@/store/reducers';
import { applyEnvBackendUrl, repairPersistedWebSocketUrl } from '@/store/settings/settingsUtils';
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';

// Top-level keys the root reducer actually owns, plus redux-persist's meta key.
// Everything else found in a stored payload is dropped before rehydration.
const OWNED_STATE_KEYS: ReadonlySet<string> = new Set([
  ...Object.keys(appReducer(undefined, { type: 'INIT' })),
  '_persist',
]);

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
 * stale cache would otherwise ride along in storage forever. (Later removed
 * slices — e.g. `dashboardApps` — need no version bump: the owned-keys filter
 * below strips any key the root reducer no longer registers.)
 *
 * Any rehydrated payload is additionally filtered down to the keys the root
 * reducer actually owns (plus redux-persist's `_persist` meta key). Stores
 * written during past dev iterations have carried unknown top-level keys
 * (`_x`, `_y`, `_z`, `_A` were observed on a device), which combineReducers
 * then warns "Unexpected keys … will be ignored" about on every dispatch.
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

  const unexpectedKeys = Object.keys(state).filter(key => !OWNED_STATE_KEYS.has(key));
  if (unexpectedKeys.length > 0) {
    state = Object.fromEntries(Object.entries(state).filter(([key]) => OWNED_STATE_KEYS.has(key)));
  }

  return applyEnvBackendUrl(repairPersistedWebSocketUrl(state));
};
