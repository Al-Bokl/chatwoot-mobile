import AsyncStorage from '@react-native-async-storage/async-storage';
import { appReducer } from '@/store/reducers';
import { applyEnvBackendUrl, repairPersistedWebSocketUrl } from '@/store/settings/settingsUtils';
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';
import { CONVERSATION_TIMESTAMP_KEYS, toUnixTimestamp } from '@/utils/camelCaseKeys';
import { resolveConversationActivityAt } from '@/utils/conversationUtils';
import { MESSAGE_STATUS } from '@/constants';
import type { Conversation } from '@/types';

// Top-level keys the root reducer actually owns, plus redux-persist's meta key.
// Everything else found in a stored payload is dropped before rehydration.
const OWNED_STATE_KEYS: ReadonlySet<string> = new Set([
  ...Object.keys(appReducer(undefined, { type: 'INIT' })),
  '_persist',
]);

// Highest schema version this module knows how to walk a stored payload up to.
// Must stay in lockstep with CURRENT_VERSION in store/index.ts (importing it
// from here would create a circular import: store/index imports this module).
const LAST_MIGRATION_VERSION = 6;

type PersistedMessageShape = { status?: string };
type PersistedConversationShape = { messages?: PersistedMessageShape[] };

/**
 * Rehydrate-only normalization for sends that were in flight when the process
 * died: they were persisted with status 'progress', and after a cold boot
 * nothing ever resolves that status (the owning thunk is gone), so the message
 * would render as an eternal spinning bubble with no recovery affordance
 * (canRetryMessage requires 'failed'). migrate runs exactly once per
 * rehydration — never mid-session — so a send genuinely in flight on the LIVE
 * process can never be touched by this sweep.
 *
 * Idempotent by construction: once rewritten to 'failed', no 'progress'
 * message remains for the next pass to find.
 */
const sweepStaleInFlightMessages = (state: {
  conversations?: { entities?: Record<string, PersistedConversationShape | undefined> };
}) => {
  const conversations = state.conversations;
  const entities = conversations?.entities;
  if (!entities) {
    return state;
  }
  let didChange = false;
  const nextEntities: Record<string, PersistedConversationShape | undefined> = {};
  for (const [id, entity] of Object.entries(entities)) {
    const messages = entity?.messages;
    if (!Array.isArray(messages)) {
      nextEntities[id] = entity;
      continue;
    }
    const hasStaleProgress = messages.some(message => message?.status === MESSAGE_STATUS.PROGRESS);
    if (!hasStaleProgress) {
      nextEntities[id] = entity;
      continue;
    }
    didChange = true;
    nextEntities[id] = {
      ...entity,
      messages: messages.map(message =>
        message?.status === MESSAGE_STATUS.PROGRESS
          ? { ...message, status: MESSAGE_STATUS.FAILED }
          : message,
      ),
    };
  }
  if (!didChange) {
    return state;
  }
  return { ...state, conversations: { ...conversations, entities: nextEntities } };
};

/**
 * v5 → v6: persisted conversation activity timestamps are made well-formed on
 * two axes, because the list row prints `timestamp` while the Latest sort orders
 * by `lastActivityAt`:
 *
 *  1. Type: every timestamp field is normalized to numeric Unix seconds (see
 *     toUnixTimestamp) — stores written by older builds can hold ISO-8601
 *     strings, which silently break the comparator and the stale-update guard
 *     with NaN comparisons.
 *  2. Presence: an entity that carries only one of `lastActivityAt`/`timestamp`
 *     gets the other filled from it. Pre-v4 stores (and any payload written
 *     before the two writers were unified) can lack `lastActivityAt` entirely,
 *     which left the row sorting on NaN while printing a real time — the source
 *     of "Latest is not descending".
 *
 * Both passes are idempotent: numeric values pass through untouched, and once
 * both fields are set neither is treated as missing again.
 */
const normalizePersistedConversationActivity = (state: {
  conversations?: { entities?: Record<string, Record<string, unknown> | undefined> };
}) => {
  const conversations = state.conversations;
  const entities = conversations?.entities;
  if (!entities) {
    return state;
  }
  let didChange = false;
  const nextEntities: Record<string, Record<string, unknown> | undefined> = {};
  for (const [id, entity] of Object.entries(entities)) {
    if (!entity) {
      nextEntities[id] = entity;
      continue;
    }
    let normalizedEntity = entity;
    for (const key of CONVERSATION_TIMESTAMP_KEYS) {
      const value = entity[key];
      if (typeof value === 'string') {
        const normalized = toUnixTimestamp(value);
        if (normalized != null) {
          if (normalizedEntity === entity) {
            normalizedEntity = { ...entity };
          }
          normalizedEntity[key] = normalized;
          didChange = true;
        }
      }
    }
    // Backfill a missing/invalid lastActivityAt from timestamp (and vice versa):
    // the resolved activity time is authoritative for both projections.
    const activityAt = resolveConversationActivityAt(
      normalizedEntity as unknown as Pick<Conversation, 'lastActivityAt' | 'timestamp'>,
    );
    if (
      activityAt != null &&
      (toUnixTimestamp(normalizedEntity.lastActivityAt) == null ||
        toUnixTimestamp(normalizedEntity.timestamp) == null)
    ) {
      if (normalizedEntity === entity) {
        normalizedEntity = { ...entity };
      }
      normalizedEntity.lastActivityAt = activityAt;
      normalizedEntity.timestamp = activityAt;
      didChange = true;
    }
    nextEntities[id] = normalizedEntity;
  }
  if (!didChange) {
    return state;
  }
  return { ...state, conversations: { ...conversations, entities: nextEntities } };
};

/**
 * redux-persist migration for the root store. Exported for direct unit testing.
 *
 * redux-persist calls migrate ONCE with the STORED version — it never replays
 * intermediate hops — so the steps below run CUMULATIVELY behind a local
 * version cursor: a store at v2 upgrading straight to v5 passes through the
 * v2→v3, v3→v4 and v4→v5 blocks in this single call. Every block is idempotent
 * (guarded by the cursor, so each runs at most once per call).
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
 * v5 → v6: legacy ISO-string timestamps on persisted conversation entities
 * are converted to numeric Unix seconds, and an entity holding only one of
 * `lastActivityAt`/`timestamp` gets the other filled from it, so the row's
 * displayed time and the Latest sort key can no longer disagree on rehydrated
 * data (see normalizePersistedConversationActivity below).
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

  // A payload written by a NEWER build carries an unknown schema; rehydrating it
  // unchanged (previously the >currentVersion check fell through) would silently
  // adopt fields this build can't interpret. Start fresh instead. Checked BEFORE
  // the loop so a future-version payload is never walked through the steps.
  if (state._persist.version > currentVersion) {
    return { ...appReducer(undefined, { type: 'INIT' }) };
  }

  // If the stored version is older than any known migration, start fresh
  if (state._persist.version < 2) {
    return { ...appReducer(undefined, { type: 'INIT' }) };
  }

  let version: number = state._persist.version;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let migratedState: any = state;

  while (version < LAST_MIGRATION_VERSION) {
    if (version === 2) {
      // v2 → v3: reset only the conversation filters to the new defaults; the
      // login session and every other slice ride along untouched.
      migratedState = {
        ...migratedState,
        conversationFilter: { filters: defaultFilterState },
      };
      version = 3;
    } else if (version === 3) {
      // v3 → v4: the auth slice moved to secure storage; delete the legacy
      // plaintext AsyncStorage copy so credentials do not linger there.
      AsyncStorage.removeItem('persist:Root/auth').catch(() => {});
      version = 4;
    } else if (version === 4) {
      // v4 → v5: strip the removed notifications slices from the payload.
      const {
        notifications: _notifications,
        notificationFilter: _notificationFilter,
        ...rest
      } = migratedState;
      migratedState = rest;
      version = 5;
    } else if (version === 5) {
      // v5 → v6: normalize legacy ISO-string timestamps and backfill a missing
      // activity timestamp on persisted conversation entities (see
      // normalizePersistedConversationActivity).
      migratedState = normalizePersistedConversationActivity(migratedState);
      version = 6;
    } else {
      // Unknown intermediate version: stop walking forward rather than
      // silently skipping a step. (Currently unreachable — the guards above
      // bound the cursor to 2..currentVersion and currentVersion ≤ 6.)
      break;
    }
  }

  const unexpectedKeys = Object.keys(migratedState).filter(key => !OWNED_STATE_KEYS.has(key));
  if (unexpectedKeys.length > 0) {
    migratedState = Object.fromEntries(
      Object.entries(migratedState).filter(([key]) => OWNED_STATE_KEYS.has(key)),
    );
  }

  // Rewrite orphaned in-flight sends to 'failed' before the payload lands on
  // the reducer (runs on every rehydration; see the helper's doc comment).
  migratedState = sweepStaleInFlightMessages(migratedState);

  // Normalize legacy persisted sort_by to latest activity ('last_activity_at_desc').
  if (
    migratedState.conversationFilter?.filters?.sort_by &&
    migratedState.conversationFilter.filters.sort_by !== 'last_activity_at_desc'
  ) {
    migratedState = {
      ...migratedState,
      conversationFilter: {
        ...migratedState.conversationFilter,
        filters: {
          ...migratedState.conversationFilter.filters,
          sort_by: 'last_activity_at_desc',
        },
      },
    };
  }

  // Environment URL pinning + WebSocket repair run exactly once, at the end,
  // regardless of how many version steps were walked. (Historically the v2
  // branch also applied them inline; both helpers are idempotent and a single
  // terminal pass covers every starting version.)
  return applyEnvBackendUrl(repairPersistedWebSocketUrl(migratedState));
};
