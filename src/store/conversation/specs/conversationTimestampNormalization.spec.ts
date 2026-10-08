import type { RootState } from '@/store';
import { configureStore } from '@reduxjs/toolkit';
import type { Conversation, Message } from '@/types';
import { toUnixTimestamp, transformConversation } from '@/utils/camelCaseKeys';
import conversationReducer from '../conversationSlice';
import filterReducer from '../conversationFilterSlice';
import { defaultFilterState } from '../conversationFilterSlice';
import {
  addConversation,
  addOrUpdateMessage,
  updateConversation,
  updateConversationLastActivity,
} from '../conversationSlice';
import { getFilteredConversations } from '../conversationSelectors';
import { migratePersistedState } from '@/store/persistMigrate';

// Realistic wire-format fixtures. Today's backend sends epoch integers on the
// list endpoint, but Rails-default datetime serialization (ISO-8601 strings)
// is what older deployments — and endpoints/events that skip the explicit
// .to_i — deliver. The fixtures mix both so both paths stay covered.
const ISO_NEWEST = '2026-10-08T02:00:00.000Z'; // 1791424800
const ISO_MIDDLE = '2026-10-08T01:00:00.000Z'; // 1791421200
const ISO_OLDEST = '2026-10-07T23:00:00.000Z'; // 1791414000
const ISO_FRESHEST = '2026-10-08T02:05:00.000Z'; // 1791425100

const rawConversation = (id: number, lastActivityAt: string, updatedAt: string) => ({
  id,
  account_id: 1,
  status: 'open',
  inbox_id: 1,
  muted: false,
  can_reply: true,
  unread_count: 0,
  uuid: `uuid-${id}`,
  priority: null,
  channel: 'Channel::Whatsapp',
  // Numeric epoch, as the list endpoint sends it today.
  timestamp: 1791400000 + id,
  // ISO-8601 strings, as Rails default serialization delivers them.
  last_activity_at: lastActivityAt,
  updated_at: updatedAt,
  created_at: '2026-10-01T10:00:00.000Z',
  first_reply_created_at: '2026-10-01T10:05:00.000Z',
  agent_last_seen_at: 1791400000,
  assignee_last_seen_at: 1791400000,
  contact_last_seen_at: 1791400000,
  waiting_since: 1791400000,
  snoozed_until: null,
  messages: [],
  meta: {
    sender: { id: id * 10, name: `Sender ${id}`, thumbnail: '', additional_attributes: {} },
    assignee: null,
    channel: 'Channel::Whatsapp',
    hmac_verified: false,
  },
});

const filters = {
  ...defaultFilterState,
  assignee_type: 'all',
  status: 'open',
} as typeof defaultFilterState;

const buildStore = () =>
  configureStore({
    reducer: {
      conversations: conversationReducer,
      conversationFilter: filterReducer,
    },
  });

type Store = ReturnType<typeof buildStore>;

const dispatchFulfilledPage = (store: Store, requestId: string, conversations: Conversation[]) => {
  store.dispatch({
    type: 'conversations/fetchConversations/pending',
    meta: {
      requestId,
      arg: {
        page: 1,
        status: 'open',
        assigneeType: 'all',
        sortBy: 'last_activity_at_desc',
        inboxId: 0,
      },
    },
  });
  store.dispatch({
    type: 'conversations/fetchConversations/fulfilled',
    payload: {
      conversations,
      meta: { mineCount: 0, unassignedCount: 0, allCount: conversations.length, hasMore: false },
    },
    meta: {
      requestId,
      arg: {
        page: 1,
        status: 'open',
        assigneeType: 'all',
        sortBy: 'last_activity_at_desc',
        inboxId: 0,
      },
    },
  });
};

const orderedIds = (store: Store) =>
  getFilteredConversations(store.getState() as unknown as RootState, filters, undefined).map(
    conversation => conversation.id,
  );

describe('toUnixTimestamp', () => {
  it('passes epoch numbers through untouched', () => {
    expect(toUnixTimestamp(1791424800)).toBe(1791424800);
    expect(toUnixTimestamp(1791424800.5)).toBe(1791424800.5);
  });

  it('converts ISO-8601 strings to unix seconds', () => {
    expect(toUnixTimestamp(ISO_NEWEST)).toBe(1791424800);
  });

  it('returns null for values it cannot interpret', () => {
    expect(toUnixTimestamp(null)).toBeNull();
    expect(toUnixTimestamp(undefined)).toBeNull();
    expect(toUnixTimestamp('not a date')).toBeNull();
    expect(toUnixTimestamp(Number.NaN)).toBeNull();
  });
});

describe('transformConversation timestamp normalization', () => {
  it('converts ISO-8601 timestamp strings to numeric unix seconds', () => {
    const transformed = transformConversation(
      rawConversation(11, ISO_NEWEST, ISO_NEWEST),
    ) as Conversation;

    expect(transformed.lastActivityAt).toBe(1791424800);
    expect(transformed.updatedAt).toBe(1791424800);
    expect(transformed.createdAt).toBe(1790848800); // 2026-10-01T10:00:00Z
    expect(transformed.firstReplyCreatedAt).toBe(1790849100); // 2026-10-01T10:05:00Z
  });

  it('keeps numeric timestamps and null values as they are', () => {
    const transformed = transformConversation({
      ...rawConversation(11, ISO_NEWEST, ISO_NEWEST),
      last_activity_at: 1791424800,
      updated_at: 1791424800.25,
      snoozed_until: null,
    }) as Conversation;

    expect(transformed.lastActivityAt).toBe(1791424800);
    expect(transformed.updatedAt).toBe(1791424800.25);
    expect(transformed.snoozedUntil).toBeNull();
  });
});

describe('conversation ordering (Latest = last_activity_at desc)', () => {
  it('sorts a fetched page by lastActivityAt regardless of payload order', () => {
    const store = buildStore();
    // Deliberately scrambled payload order.
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(33, ISO_OLDEST, ISO_OLDEST)),
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
    ]);

    expect(orderedIds(store)).toEqual([11, 22, 33]);
  });

  it('moves a conversation to the top when it becomes active (message.created flow)', () => {
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
      transformConversation(rawConversation(33, ISO_OLDEST, ISO_OLDEST)),
    ]);

    // The dispatch sequence onMessageCreated performs: the activity bump
    // (value normalized exactly like the connector does) plus the message.
    const lastActivityAt = toUnixTimestamp(ISO_FRESHEST) ?? toUnixTimestamp(1791425100);
    expect(lastActivityAt).toBe(1791425100);
    store.dispatch(updateConversationLastActivity({ conversationId: 33, lastActivityAt }));
    const message = {
      id: 901,
      conversationId: 33,
      createdAt: 1791425100,
      messageType: 0,
      content: 'new message',
      status: 'sent',
      contentAttributes: {},
    } as unknown as Message;
    store.dispatch(addOrUpdateMessage(message));

    expect(orderedIds(store)).toEqual([33, 11, 22]);
    // The row content updated too: the deprecated display timestamp follows
    // the newest message.
    const moved = getFilteredConversations(
      store.getState() as unknown as RootState,
      filters,
      undefined,
    )[0];
    expect(moved.timestamp).toBe(1791425100);
  });

  it('inserts a newly created conversation at its activity position, not the end', () => {
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
    ]);

    store.dispatch(
      addConversation(transformConversation(rawConversation(44, ISO_FRESHEST, ISO_FRESHEST))),
    );

    expect(orderedIds(store)).toEqual([44, 11, 22]);
  });

  it('keeps ordering stable when an older page merges in (pagination)', () => {
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
    ]);
    dispatchFulfilledPage(store, 'r2', [
      transformConversation(rawConversation(33, ISO_OLDEST, ISO_OLDEST)),
      // Existing id re-delivered identically (page overlap): no reorder.
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
    ]);

    expect(orderedIds(store)).toEqual([11, 22, 33]);
  });

  it('rejects a stale conversation update instead of overwriting newer activity', () => {
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
      transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
    ]);

    // An older snapshot arrives (e.g. a queued realtime event from before the
    // fresh fetch): updatedAt older than the stored one, and its
    // lastActivityAt is stale. The store must keep the fresh entity.
    const stale = transformConversation(rawConversation(11, ISO_OLDEST, ISO_OLDEST));
    store.dispatch(updateConversation(stale));

    expect(orderedIds(store)).toEqual([11, 22]);
    const entity = (store.getState() as unknown as RootState).conversations.entities[11];
    expect(entity.lastActivityAt).toBe(1791424800);
  });

  it('rejects a stale update when the stored entity has a legacy ISO-string updatedAt', () => {
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
    ]);
    // Simulate a legacy persisted entity (pre-v6 store): updatedAt is a string.
    store.dispatch(
      updateConversation({
        ...transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
        updatedAt: ISO_NEWEST,
      }),
    );

    const stale = transformConversation(rawConversation(11, ISO_OLDEST, ISO_OLDEST));
    store.dispatch(updateConversation(stale));

    const entity = (store.getState() as unknown as RootState).conversations.entities[11];
    expect(entity.lastActivityAt).toBe(1791424800);
  });
});

describe('persisted-state rehydration (v5 → v6 migration)', () => {
  it('normalizes legacy ISO-string timestamps on rehydrated conversations', async () => {
    const legacyState = {
      _persist: { version: 5 },
      conversations: {
        ids: [11, 22, 33],
        entities: {
          // Insertion order is stale (33 was last active when persisted, but
          // 11 has since become more active — order here is deliberately wrong).
          11: {
            ...transformConversation(rawConversation(11, ISO_NEWEST, ISO_NEWEST)),
            lastActivityAt: ISO_NEWEST,
            updatedAt: ISO_NEWEST,
          },
          22: {
            ...transformConversation(rawConversation(22, ISO_MIDDLE, ISO_MIDDLE)),
            lastActivityAt: ISO_MIDDLE,
            updatedAt: ISO_MIDDLE,
          },
          33: {
            ...transformConversation(rawConversation(33, ISO_OLDEST, ISO_OLDEST)),
            lastActivityAt: ISO_OLDEST,
            updatedAt: ISO_OLDEST,
          },
        },
      },
    };

    const migrated = (await migratePersistedState(legacyState, 6)) as {
      conversations: { entities: Record<number, Conversation> };
    };

    expect(migrated.conversations.entities[11].lastActivityAt).toBe(1791424800);
    expect(migrated.conversations.entities[22].updatedAt).toBe(1791421200);

    // And the rehydrated entities sort correctly through the real selector,
    // even when they land in the store in the stale persisted order (oldest
    // first — insertion order must not survive a working sort).
    const store = buildStore();
    dispatchFulfilledPage(store, 'r1', [
      migrated.conversations.entities[33],
      migrated.conversations.entities[22],
      migrated.conversations.entities[11],
    ]);

    expect(orderedIds(store)).toEqual([11, 22, 33]);
  });
});
