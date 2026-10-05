import { configureStore, ThunkAction, Action, Middleware, AnyAction } from '@reduxjs/toolkit';
import {
  persistStore,
  persistReducer,
  createTransform,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from 'redux-persist';
import { appReducer } from '@/store/reducers';
import { setStore } from './storeAccessor';
import { contactListenerMiddleware } from './contact/contactListener';
import { hybridStorage } from '@/utils/persistHybridStorage';
import { migratePersistedState } from './persistMigrate';
import { logoutMiddleware } from './logoutMiddleware';
import {
  authPersistMiddleware,
  restoreAuthFromSecureStorage,
} from '@/store/auth/authPersistMiddleware';

// Disable this in testing environment
const shouldLoadDebugger = __DEV__ && !process.env.JEST_WORKER_ID;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const reactotronInstance = shouldLoadDebugger ? require('../../ReactotronConfig').default : null;

const CURRENT_VERSION = 5;

// Slices excluded from the persisted payload. `auth` carries the session
// credentials and is mirrored to Keychain/Keystore by authPersistMiddleware
// (restored in migrate), so no plaintext copy rides along in the AsyncStorage
// cache blob. The rest are high-frequency ephemeral state whose persistence
// would only add write pressure (typing churn, per-keystroke composer content,
// transient players and search results).
//
// redux-persist v6 has no `partialize` config — exclusion is done with a
// transform whose inbound returns undefined for the dropped slices
// (JSON.stringify then omits those keys entirely).
const EPHEMERAL_SLICES: readonly string[] = [
  'auth',
  'connection',
  'conversationTyping',
  'sendMessage',
  'audioPlayer',
  'search',
  // Transient list UI state: bulk-selection ids (whole Conversation objects!)
  // and the header's sheet/search state. Persisting them only re-serialized
  // churn until AppTabs' mount effect dispatches setCurrentState('none') +
  // clearSelection(); both slices default to safe no-ops ('none', {}, null)
  // when absent on rehydrate, and every consumer reads them via selectors that
  // tolerate the defaults.
  'conversationHeader',
  'selectedConversation',
];

const stripEphemeralSlices = createTransform(
  // inbound (state → storage): drop the ephemeral slices wholesale.
  (subState: unknown, key: string | number | symbol) =>
    EPHEMERAL_SLICES.includes(String(key)) ? undefined : subState,
  // outbound (storage → state): rehydrate whatever survived, untouched.
  (subState: unknown) => subState,
);

/**
 * The persist migrate hook: strips unknown keys and restores the auth slice.
 *
 * redux-persist awaits whatever this returns, but the two steps must still be
 * composed with an `await`: `migratePersistedState` is async, and handing its
 * PROMISE to `restoreAuthFromSecureStorage` makes the auth restore spread the
 * promise object into the payload — on a core-js-polyfilled runtime those
 * promise instances carry own enumerable internal fields, which surfaced on
 * devices as the recurring `Unexpected keys "_x", "_y", "_z", "_A"` reducer
 * warning (native promises spread clean, which is why jest masked it).
 * Exported for the rehydration regression spec.
 */
export const migratePersistedStateAndRestoreAuth = async (
  state: unknown,
  version: number,
): Promise<unknown> =>
  restoreAuthFromSecureStorage(
    (await migratePersistedState(state, version)) as unknown as Record<string, unknown> | undefined,
  );

const persistConfig = {
  key: 'Root',
  version: CURRENT_VERSION,
  storage: hybridStorage,
  transforms: [stripEphemeralSlices],
  // redux-persist's default (5 s) seals rehydration before the payload lands on
  // cold boots: reading the multi-MB cache blob from SQLite plus the chunked
  // Keystore reads in restoreAuthFromSecureStorage regularly exceeds it, and a
  // sealed timeout DISCARDS the stored cache (and re-persists the empty state
  // over it). 30 s still bounds a genuinely hung storage (PersistGate lifts
  // with defaults) while letting slow-but-working devices rehydrate in full.
  timeout: 30000,
  migrate: migratePersistedStateAndRestoreAuth,
};

const middlewares: Middleware[] = [
  contactListenerMiddleware.middleware,
  authPersistMiddleware,
  logoutMiddleware,
];

const rootReducer = (state: ReturnType<typeof appReducer>, action: AnyAction) => {
  if (action.type === 'auth/logout') {
    const initialState = appReducer(undefined, { type: 'INIT' });
    return { ...initialState, settings: state.settings };
  }
  return appReducer(state, action);
};

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
  reducer: persistedReducer,
  enhancers: getDefaultEnhancers =>
    shouldLoadDebugger
      ? getDefaultEnhancers().concat(reactotronInstance.createEnhancer!())
      : getDefaultEnhancers(),
  middleware: getDefaultMiddleware =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [
          FLUSH,
          REHYDRATE,
          PAUSE,
          PERSIST,
          PURGE,
          REGISTER,
          'auth/setCurrentUserAvailability',
          'contact/updateContactsPresence',
        ],
        // The store persists an offline cache of every conversation, message
        // list and contact, so the dev-only full-state scan exceeds the 32ms
        // default on its first cache-cold walk after rehydration. warnAfter
        // only gates this perf hint — non-serializable values are still
        // reported at any threshold. 256 matches immutableCheck below, which
        // was raised for the same large-state reason.
        warnAfter: 256,
      },
      immutableCheck: { warnAfter: 256 },
    }).concat(middlewares) as typeof getDefaultMiddleware extends (...args: unknown[]) => infer R
      ? R
      : never,
});

// TODO: Please get rid of this
setStore(store);

export const persistor = persistStore(store);

export type AppDispatch = typeof store.dispatch;
export type RootState = ReturnType<typeof store.getState>;
export type AppThunk<ReturnType = void> = ThunkAction<
  ReturnType,
  RootState,
  unknown,
  Action<string>
>;
