import type { RootState } from '@/store';
import { configureStore } from '@reduxjs/toolkit';
import type { Conversation, Message } from '@/types';
import { transformConversation } from '@/utils/camelCaseKeys';
import { resolveConversationActivityAt } from '@/utils/conversationUtils';
import conversationReducer, {
  addConversation,
  addOrUpdateMessage,
  updateConversation,
  updateConversationLastActivity,
} from '../conversationSlice';
import filterReducer, { defaultFilterState } from '../conversationFilterSlice';
import { getFilteredConversations } from '../conversationSelectors';
import { migratePersistedState } from '@/store/persistMigrate';
import { MESSAGE_STATUS } from '@/constants';

/**
 * Regression suite for the "Latest is not descending" report.
 *
 * Root cause: the row prints `conversation.timestamp` while the Latest comparator
 * orders by `conversation.lastActivityAt`. Both are projections of the backend's
 * single `last_activity_at`; any writer that moved one without the other made a
 * row display "now" while keeping its old position. These tests pin the invariant
 * that the two projections cannot diverge, on every path that moves activity
 * (fetch → store → realtime message → optimistic send → new conversation →
 * rehydration), and that a malformed timestamp can never break the ordering.
 */

const rawConversation = (
  id: number,
  lastActivityAt: string | number | null,
  extra: Record<string, unknown> = {},
) => ({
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
  timestamp: lastActivityAt,
  last_activity_at: lastActivityAt,
  updated_at: 1791400000 + id,
  created_at: 1791400000,
  first_reply_created_at: 1791400000,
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
  ...extra,
});

const conv = (id: number, activityAt: number, extra: Record<string, unknown> = {}) =>
  transformConversation({
    ...rawConversation(id, activityAt),
    ...extra,
  }) as Conversation;

const filters = {
  ...defaultFilterState,
  assignee_type: 'all',
  status: 'open',
} as typeof defaultFilterState;

const buildStore = () =>
  configureStore({
    reducer: { conversations: conversationReducer, conversationFilter: filterReducer },
  });

type Store = ReturnType<typeof buildStore>;

const dispatchPage = (store: Store, requestId: string, conversations: Conversation[]) => {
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

const orderedIds = (store: Store, f = filters) =>
  getFilteredConversations(store.getState() as unknown as RootState, f, undefined).map(c => c.id);

const entity = (store: Store, id: number) =>
  (store.getState() as unknown as RootState).conversations.entities[id] as Conversation;

const buildMessage = (
  id: number,
  conversationId: number,
  createdAt: number,
  extra: Record<string, unknown> = {},
) =>
  ({
    id,
    conversationId,
    createdAt,
    messageType: 1,
    content: `message ${id}`,
    status: 'sent',
    attachments: [],
    contentAttributes: {},
    ...extra,
  }) as unknown as Message;

// Seed an entity that arrived in a shape the current writers no longer produce:
// the two activity projections disagree (this is what the pre-fix store could hold).
const withDivergentActivity = (
  base: Conversation,
  lastActivityAt: unknown,
  timestamp: unknown,
): Conversation => ({ ...base, lastActivityAt, timestamp }) as unknown as Conversation;

describe('activity time keeps display and sort projections in sync', () => {
  it('sorts a fetched page by activity time regardless of payload order', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(33, 1000), conv(11, 3000), conv(22, 2000)]);

    expect(orderedIds(store)).toEqual([11, 22, 33]);
  });

  it('a new incoming message moves its conversation to the top immediately', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 3000), conv(22, 2000), conv(33, 1000)]);

    // What onMessageCreated does: bump activity, then merge the message.
    store.dispatch(updateConversationLastActivity({ conversationId: 33, lastActivityAt: 5000 }));
    store.dispatch(addOrUpdateMessage(buildMessage(901, 33, 5000)));

    expect(orderedIds(store)).toEqual([33, 11, 22]);
  });

  it('keeps timestamp and lastActivityAt equal after every activity writer', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 3000), conv(22, 2000)]);

    store.dispatch(updateConversationLastActivity({ conversationId: 22, lastActivityAt: 6000 }));
    const afterActivity = entity(store, 22);
    expect(afterActivity.lastActivityAt).toBe(6000);
    expect(afterActivity.timestamp).toBe(6000);

    store.dispatch(addOrUpdateMessage(buildMessage(902, 11, 7000)));
    const afterMessage = entity(store, 11);
    expect(afterMessage.lastActivityAt).toBe(7000);
    expect(afterMessage.timestamp).toBe(7000);

    store.dispatch(
      updateConversation({ ...conv(11, 7000), status: 'pending' as const, updatedAt: 1791399999 }),
    );
    const afterUpdate = entity(store, 11);
    expect(afterUpdate.lastActivityAt).toBe(7000);
    expect(afterUpdate.timestamp).toBe(7000);
  });

  it('repositions (not just promotes) a conversation the realtime payload reports as active', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 9000), conv(22, 5000), conv(33, 1000)]);

    // A conversation sitting in the middle becomes active: it must land between
    // the neighbours its new time implies, not merely at the top or bottom.
    store.dispatch(updateConversationLastActivity({ conversationId: 33, lastActivityAt: 7000 }));

    expect(orderedIds(store)).toEqual([11, 33, 22]);
    expect(entity(store, 33).timestamp).toBe(7000);
  });

  it('an optimistic send does not break ordering and keeps both projections equal', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 3000), conv(22, 2000), conv(33, 1000)]);

    // sendMessage dispatch 1: the pending (progress) message at "now".
    const pending = buildMessage(903, 33, 8000, {
      echoId: 'echo-903',
      status: MESSAGE_STATUS.PROGRESS,
      messageType: 0,
    });
    store.dispatch(addOrUpdateMessage(pending));
    const afterPending = entity(store, 33);
    expect(afterPending.lastActivityAt).toBe(8000);
    expect(afterPending.timestamp).toBe(8000);
    expect(orderedIds(store)).toEqual([33, 11, 22]);

    // sendMessage dispatch 2: the server echo replaces the pending message.
    store.dispatch(
      addOrUpdateMessage(buildMessage(903, 33, 8000, { echoId: 'echo-903', status: 'sent' })),
    );
    expect(orderedIds(store)).toEqual([33, 11, 22]);

    // A stale echo of an older message must not drag the conversation back down.
    store.dispatch(addOrUpdateMessage(buildMessage(500, 33, 500)));
    expect(orderedIds(store)).toEqual([33, 11, 22]);
    expect(entity(store, 33).lastActivityAt).toBe(8000);
    expect(entity(store, 33).timestamp).toBe(8000);
  });

  it('a newly created conversation appears at its activity position, not at the end', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 9000), conv(22, 1000)]);

    // Mid-range activity: belongs between 11 and 22.
    store.dispatch(addConversation(conv(44, 5000)));

    expect(orderedIds(store)).toEqual([11, 44, 22]);
    expect(entity(store, 44).timestamp).toBe(5000);
    expect(entity(store, 44).lastActivityAt).toBe(5000);
  });

  it('a conversation created with only a display timestamp is positioned by it', () => {
    const store = buildStore();
    dispatchPage(store, 'r1', [conv(11, 9000), conv(22, 1000)]);

    // conversation.created payloads always carry last_activity_at, but a partial
    // one (legacy/alternate producer) must still not sort on NaN.
    store.dispatch(addConversation(withDivergentActivity(conv(44, 5000), undefined, 5000)));

    expect(orderedIds(store)).toEqual([11, 44, 22]);
    expect(entity(store, 44).lastActivityAt).toBe(5000);
  });
});

describe('the Latest comparator cannot be broken by malformed timestamps', () => {
  const cases: [string, unknown, unknown][] = [
    ['both missing', undefined, undefined],
    ['lastActivityAt missing', undefined, 5000],
    ['timestamp missing', 5000, undefined],
    ['both non-numeric strings', 'not-a-date', 'not-a-date'],
    ['NaN values', Number.NaN, Number.NaN],
    ['null values', null, null],
  ];

  it.each(cases)(
    'stays fully ordered with %s on some rows',
    (_label, brokenActivity, brokenTimestamp) => {
      const store = buildStore();
      dispatchPage(store, 'r1', [
        conv(11, 9000),
        withDivergentActivity(conv(22, 1000), brokenActivity, brokenTimestamp),
        conv(33, 5000),
      ]);

      const state = store.getState() as unknown as RootState;
      const ids = getFilteredConversations(state, filters, undefined).map(c => c.id);

      // Every conversation is present — a NaN comparison must not scramble or drop rows.
      expect(ids).toHaveLength(3);
      expect(new Set(ids)).toEqual(new Set([11, 22, 33]));

      // The rendered order is non-increasing by resolved activity time. A malformed
      // timestamp resolves to 0 (sorts last) instead of leaking NaN, which Array#sort
      // would treat as "equal" and leave the whole array partly unordered.
      const resolved = ids.map(id => resolveConversationActivityAt(entity(store, id)) ?? 0);
      for (let i = 1; i < resolved.length; i += 1) {
        expect(resolved[i - 1]).toBeGreaterThanOrEqual(resolved[i]);
      }

      // Row 11 (9000) is the most active and must lead; row 22's own recoverable
      // value — 1000 overridden by the case's broken pair — lands wherever the
      // resolver puts it, never in front of row 11.
      expect(ids[0]).toBe(11);
    },
  );

  it('keeps equal-activity rows in the order the server returned them (stable)', () => {
    const store = buildStore();
    // All three share an activity time; the payload order (already sorted by the
    // backend's `last_activity_at DESC, id DESC`) must survive the client sort.
    dispatchPage(store, 'r1', [conv(33, 4000), conv(22, 4000), conv(11, 4000)]);

    expect(orderedIds(store)).toEqual([33, 22, 11]);

    // And a re-delivery of the same page does not reshuffle them.
    dispatchPage(store, 'r2', [conv(33, 4000), conv(22, 4000), conv(11, 4000)]);
    expect(orderedIds(store)).toEqual([33, 22, 11]);
  });

  it('orders by latest activity even if legacy sort_by values like created_at_asc or priority_desc are passed', () => {
    const store = buildStore();
    // Distinct activity times: 11 (9000), 33 (5000), 22 (1000)
    dispatchPage(store, 'r1', [
      conv(11, 9000, { created_at: 1791300500, priority: 'urgent' }),
      conv(22, 1000, { created_at: 1791300100, priority: 'low' }),
      conv(33, 5000, { created_at: 1791300900, priority: 'medium' }),
    ]);

    expect(orderedIds(store, { ...filters, sort_by: 'created_at_asc' })).toEqual([11, 33, 22]);
    expect(orderedIds(store, { ...filters, sort_by: 'priority_desc' })).toEqual([11, 33, 22]);
  });
});

describe('legacy persisted conversations are repaired on rehydration', () => {
  const legacyEntity = (id: number, activityAt: number, extra: Record<string, unknown> = {}) => ({
    ...conv(id, activityAt),
    ...extra,
  });

  it('backfills a missing lastActivityAt from the display timestamp', async () => {
    const legacyState = {
      _persist: { version: 5 },
      conversations: {
        ids: [11, 22],
        entities: {
          // Pre-v4 shape: only `timestamp` was ever written on this path.
          11: legacyEntity(11, 8000, { timestamp: 8000, lastActivityAt: undefined }),
          22: legacyEntity(22, 2000),
        },
      },
    };

    const migrated = (await migratePersistedState(legacyState, 6)) as {
      conversations: { entities: Record<number, Conversation> };
    };

    expect(migrated.conversations.entities[11].lastActivityAt).toBe(8000);
    expect(migrated.conversations.entities[11].timestamp).toBe(8000);

    // And the repaired entity sorts into its correct position, not the end.
    const store = buildStore();
    dispatchPage(store, 'r1', [
      migrated.conversations.entities[22],
      migrated.conversations.entities[11],
    ]);
    expect(orderedIds(store)).toEqual([11, 22]);
  });

  it('backfills a missing timestamp from lastActivityAt (the inverse direction)', async () => {
    const legacyState = {
      _persist: { version: 5 },
      conversations: {
        ids: [11],
        entities: { 11: legacyEntity(11, 8000, { timestamp: undefined }) },
      },
    };

    const migrated = (await migratePersistedState(legacyState, 6)) as {
      conversations: { entities: Record<number, Conversation> };
    };

    expect(migrated.conversations.entities[11].timestamp).toBe(8000);
    expect(migrated.conversations.entities[11].lastActivityAt).toBe(8000);
  });

  it('converts legacy ISO strings and keeps both projections equal', async () => {
    const iso = '2026-10-08T02:00:00.000Z'; // 1791424800
    const legacyState = {
      _persist: { version: 5 },
      conversations: {
        ids: [11],
        entities: {
          11: { ...conv(11, 1791424800), lastActivityAt: iso, timestamp: iso },
        },
      },
    };

    const migrated = (await migratePersistedState(legacyState, 6)) as {
      conversations: { entities: Record<number, Conversation> };
    };

    expect(migrated.conversations.entities[11].lastActivityAt).toBe(1791424800);
    expect(migrated.conversations.entities[11].timestamp).toBe(1791424800);
  });

  it('is idempotent: a second migration pass is a no-op', async () => {
    const legacyState = {
      _persist: { version: 5 },
      conversations: {
        ids: [11],
        entities: { 11: legacyEntity(11, 8000, { timestamp: 8000, lastActivityAt: undefined }) },
      },
    };

    const once = await migratePersistedState(legacyState, 6);
    const twice = await migratePersistedState(once, 6);

    // Already at the current version, so the payload passes through untouched.
    expect(twice).toBe(once);
    expect((twice as typeof once).conversations.entities[11].lastActivityAt).toBe(8000);
  });
});

describe('resolveConversationActivityAt', () => {
  it('prefers the newer of the two projections', () => {
    const activity = (values: { lastActivityAt: unknown; timestamp: unknown }) =>
      resolveConversationActivityAt(values as unknown as Conversation);
    expect(activity({ lastActivityAt: 100, timestamp: 200 })).toBe(200);
    expect(activity({ lastActivityAt: 300, timestamp: 200 })).toBe(300);
  });

  it('falls back to whichever projection is usable', () => {
    const activity = (values: { lastActivityAt: unknown; timestamp: unknown }) =>
      resolveConversationActivityAt(values as unknown as Conversation);
    expect(activity({ lastActivityAt: 100, timestamp: undefined })).toBe(100);
    expect(activity({ lastActivityAt: undefined, timestamp: 200 })).toBe(200);
  });

  it('returns null rather than NaN when neither is usable', () => {
    expect(
      resolveConversationActivityAt({
        lastActivityAt: 'nope',
        timestamp: null,
      } as unknown as Conversation),
    ).toBeNull();
  });
});

describe('ordering regression: production screenshot reproduction & tiebreaking', () => {
  it('strictly orders conversations descending by activity matching the production dataset', () => {
    // Real timestamps from the production incident:
    // #18998: 1791421933
    // #18997: 1791421599
    // #18995: 1791421307
    // #18994: 1791420996
    // #18992: 1791420982
    // #18991: 1791420465
    // #18990: 1791419673
    // #18989: 1791419611
    const prodConversations = [
      conv(18998, 1791421933),
      conv(18997, 1791421599),
      conv(18995, 1791421307),
      conv(18994, 1791420996),
      conv(18992, 1791420982),
      conv(18991, 1791420465),
      conv(18990, 1791419673),
      conv(18999, 1791419611),
    ];

    // Dispatch in reverse / shuffled order to ensure sort does not rely on server arrival order
    const shuffled = [...prodConversations].reverse();
    const store = buildStore();
    dispatchPage(store, 'p1', shuffled);

    const ordered = orderedIds(store);
    expect(ordered).toEqual([18998, 18997, 18995, 18994, 18992, 18991, 18990, 18999]);
  });
});
