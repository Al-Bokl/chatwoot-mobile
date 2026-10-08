/**
 * Integration coverage for the two paths the "Latest is not descending" report
 * implicated but the pure-reducer tests cannot reach end to end:
 *
 *  1. ActionCable realtime — message.created / message.updated dispatched through
 *     the real connector into a real store, then read back through the real
 *     selector. This is what makes a conversation move the moment a message
 *     arrives (or an edit lands).
 *  2. The optimistic send flow — sendMessage's progress → sent dispatches into a
 *     real store, so "my own reply must not break the ordering" is pinned on the
 *     real thunk rather than on a hand-rolled dispatch sequence.
 *
 * The real store reducer is used for `@/store`; the socket itself is mocked (it is
 * not under test here) while the connector's event wiring and handlers are real.
 */

jest.mock('@kesha-antonov/react-native-action-cable', () => {
  const channels: Record<string, unknown> = {};
  const perform = jest.fn();
  // The channel created by the most recent consumer: init() builds a new one each
  // time, so `fire` must target the live channel, not the first one ever made.
  let currentChannel: { fire: (payload: unknown) => void } | null = null;

  const ActionCable = {
    createConsumer: jest.fn(() => {
      const handlers: Record<string, (...args: never[]) => void> = {};
      const channel = {
        on: jest.fn((event: string, handler: (...args: never[]) => void) => {
          handlers[event] = handler;
        }),
        removeListener: jest.fn(),
        unsubscribe: jest.fn(),
        perform,
        fire: (payload: unknown) => handlers.received?.(payload as never),
      };
      currentChannel = channel;
      return {
        subscriptions: { create: jest.fn(() => channel) },
        disconnect: jest.fn(),
        connection: undefined,
      };
    }),
  };

  const Cable = jest.fn().mockImplementation(() => ({
    channels,
    setChannel: jest.fn((name: string, channel: unknown) => {
      channels[name] = channel;
      return channel;
    }),
    channel: jest.fn((name: string) => channels[name]),
  }));

  return {
    ActionCable,
    Cable,
    __fire: (payload: unknown) => currentChannel?.fire(payload),
  };
});

// A real store for the connector to dispatch into; the socket is mocked above.
// eslint-disable-next-line import/first
jest.mock('@/store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { configureStore } = require('@reduxjs/toolkit');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const conversationReducer = require('@/store/conversation/conversationSlice').default;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const filterReducer = require('@/store/conversation/conversationFilterSlice').default;
  return {
    store: configureStore({
      reducer: { conversations: conversationReducer, conversationFilter: filterReducer },
    }),
  };
});

// The send thunk posts through the service; keep the network out of the test.
// eslint-disable-next-line import/first
jest.mock('@/store/conversation/conversationService', () => ({
  ConversationService: { sendMessage: jest.fn() },
}));

// eslint-disable-next-line import/first
import * as cableModule from '@kesha-antonov/react-native-action-cable';
// eslint-disable-next-line import/first
import actionCableConnector from '../actionCable';
// eslint-disable-next-line import/first
import { store } from '@/store';
// eslint-disable-next-line import/first
import { ConversationService } from '@/store/conversation/conversationService';
// eslint-disable-next-line import/first
import { conversationActions } from '@/store/conversation/conversationActions';
// eslint-disable-next-line import/first
import { clearAllConversations } from '@/store/conversation/conversationSlice';
// eslint-disable-next-line import/first
import type { Conversation } from '@/types';
// eslint-disable-next-line import/first
import type { RootState } from '@/store';
// eslint-disable-next-line import/first
import { getFilteredConversations } from '@/store/conversation/conversationSelectors';
// eslint-disable-next-line import/first
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';
// eslint-disable-next-line import/first
import { transformConversation } from '@/utils/camelCaseKeys';

const mocked = cableModule as unknown as {
  __fire: (payload: unknown) => void;
};

const config = {
  pubSubToken: 'token-1',
  webSocketUrl: 'wss://chat.albokl.com/cable',
  accountId: 7,
  userId: 99,
};

const filters = {
  ...defaultFilterState,
  assignee_type: 'all',
  status: 'all',
} as typeof defaultFilterState;

const seedConversation = (
  id: number,
  activityAt: number,
  overrides: Record<string, unknown> = {},
) =>
  transformConversation({
    id,
    account_id: 7,
    status: 'open',
    inbox_id: 1,
    muted: false,
    can_reply: true,
    unread_count: 0,
    uuid: `uuid-${id}`,
    priority: null,
    channel: 'Channel::Whatsapp',
    timestamp: activityAt,
    last_activity_at: activityAt,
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
    ...overrides,
  }) as Conversation;

// Seed through the real reducer (the fetch path) so ids/entities are genuine.
const seed = (conversations: Conversation[]) => {
  store.dispatch({
    type: 'conversations/fetchConversations/pending',
    meta: {
      requestId: 'seed',
      arg: {
        page: 1,
        status: 'all',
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
      requestId: 'seed',
      arg: {
        page: 1,
        status: 'all',
        assigneeType: 'all',
        sortBy: 'last_activity_at_desc',
        inboxId: 0,
      },
    },
  });
};

const orderedIds = () =>
  getFilteredConversations(store.getState() as unknown as RootState, filters, undefined).map(
    c => c.id,
  );

const currentEntity = (id: number) =>
  (store.getState() as unknown as RootState).conversations.entities[id] as Conversation;

const messageCreatedPayload = (
  conversationId: number,
  messageId: number,
  createdAt: number,
  nested: Record<string, unknown> | null,
) => ({
  account_id: 7,
  id: messageId,
  conversation_id: conversationId,
  created_at: createdAt,
  message_type: 0,
  content: `message ${messageId}`,
  private: false,
  status: 'sent',
  content_attributes: {},
  attachments: [],
  conversation: nested,
});

describe('ActionCable realtime conversation ordering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    store.dispatch(clearAllConversations());
    actionCableConnector.init(config);
  });

  afterEach(() => {
    actionCableConnector.disconnect();
  });

  // The connector's onReceived ignores events for another account.
  const fire = (event: string, data: unknown) => mocked.__fire({ event, data });

  it('message.created moves the conversation to the top and keeps both projections equal', () => {
    seed([seedConversation(11, 9000), seedConversation(22, 5000), seedConversation(33, 1000)]);
    expect(orderedIds()).toEqual([11, 22, 33]);

    fire(
      'message.created',
      messageCreatedPayload(33, 901, 12000, {
        unread_count: 1,
        last_activity_at: 12000,
      }),
    );

    expect(orderedIds()).toEqual([33, 11, 22]);
    const moved = currentEntity(33);
    expect(moved.lastActivityAt).toBe(12000);
    expect(moved.timestamp).toBe(12000);
  });

  it('message.created without the nested conversation still repositions, using the message time', () => {
    seed([seedConversation(11, 9000), seedConversation(22, 5000), seedConversation(33, 1000)]);

    // Older backend events omit the nested object entirely; the message's own
    // created_at is the fallback, so the row still moves instead of stranding at NaN.
    fire('message.created', messageCreatedPayload(33, 902, 13000, null));

    expect(orderedIds()).toEqual([33, 11, 22]);
    const moved = currentEntity(33);
    expect(moved.lastActivityAt).toBe(13000);
    expect(moved.timestamp).toBe(13000);
  });

  it('message.created carrying an ISO-string activity time is normalized, not NaN', () => {
    seed([seedConversation(11, 1791424800), seedConversation(22, 1791421200)]);

    fire(
      'message.created',
      messageCreatedPayload(22, 903, 1791426000, {
        unread_count: 1,
        last_activity_at: '2026-10-08T02:20:00.000Z', // 1791426000
      }),
    );

    expect(orderedIds()).toEqual([22, 11]);
    const moved = currentEntity(22);
    expect(moved.lastActivityAt).toBe(1791426000);
    expect(moved.timestamp).toBe(1791426000);
  });

  it('message.updated keeps the two projections in step', () => {
    seed([seedConversation(11, 9000), seedConversation(22, 5000)]);

    fire(
      'message.updated',
      messageCreatedPayload(11, 904, 6000, {
        unread_count: 0,
        last_activity_at: 6000,
      }),
    );

    const updated = currentEntity(11);
    expect(updated.lastActivityAt).toBe(updated.timestamp);
  });

  it('ignores events for another account', () => {
    seed([seedConversation(11, 9000), seedConversation(22, 5000)]);

    mocked.__fire({
      event: 'message.created',
      data: {
        ...messageCreatedPayload(22, 905, 20000, { unread_count: 1, last_activity_at: 20000 }),
        account_id: 999,
      },
    });

    expect(orderedIds()).toEqual([11, 22]);
  });
});

describe('optimistic send ordering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    store.dispatch(clearAllConversations());
    seed([seedConversation(11, 9000), seedConversation(22, 5000), seedConversation(33, 1000)]);
  });

  it('a reply send moves its conversation to the top and never breaks the order', async () => {
    // sendMessage stamps the pending message with the current time; the server
    // echo carries the backend's created_at for the same message.
    const sentAt = Math.floor(Date.now() / 1000);
    (ConversationService.sendMessage as jest.Mock).mockResolvedValueOnce({
      id: 910,
      conversation_id: 33,
      content: 'my reply',
      echo_id: 'echo-1',
      created_at: sentAt,
      message_type: 1,
      content_attributes: {},
      attachments: [],
      conversation: { unread_count: 0, last_activity_at: sentAt },
    });

    await store.dispatch(
      conversationActions.sendMessage({
        conversationId: 33,
        message: 'my reply',
        private: false,
        sender: { id: 99 },
      }) as never,
    );

    expect(orderedIds()).toEqual([33, 11, 22]);
    const sent = currentEntity(33);
    expect(sent.lastActivityAt).toBe(sent.timestamp);
    expect(sent.lastActivityAt).toBe(sentAt);
  });

  it('a stale server echo does not drag a just-active conversation back down', async () => {
    (ConversationService.sendMessage as jest.Mock).mockResolvedValueOnce({
      id: 911,
      conversation_id: 33,
      content: 'delayed reply',
      echo_id: 'echo-2',
      // An old created_at (e.g. a queued send flushed late) must not move the row.
      created_at: 2000,
      message_type: 1,
      content_attributes: {},
      attachments: [],
      conversation: { unread_count: 0, last_activity_at: 2000 },
    });

    await store.dispatch(
      conversationActions.sendMessage({
        conversationId: 33,
        message: 'delayed reply',
        private: false,
        sender: { id: 99 },
      }) as never,
    );

    expect(orderedIds()).toEqual([33, 11, 22]);
    const sent = currentEntity(33);
    expect(sent.lastActivityAt).toBe(sent.timestamp);
    // The pending send already moved it to "now"; the stale echo cannot undo that.
    expect(sent.lastActivityAt).toBeGreaterThan(9000);
  });
});
