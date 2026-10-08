import conversationReducer, {
  addConversation,
  updateConversation,
  addOrUpdateMessage,
  CONVERSATIONS_PER_PAGE,
  MAX_MESSAGES_PER_CONVERSATION,
} from '../conversationSlice';
import { conversation } from './conversationMockData';
import { conversationActions } from '../conversationActions';
import { MESSAGE_STATUS } from '@/constants';
import type { Message } from '@/types/Message';
import type { MessagesResponse } from '../conversationTypes';

const fetchFulfilledWith = (
  conversations: (typeof conversation)[],
  metaExtras: Record<string, unknown> = {},
) =>
  conversationActions.fetchConversations.fulfilled(
    {
      conversations,
      meta: {
        mineCount: 0,
        unassignedCount: 0,
        allCount: 0,
        ...metaExtras,
      },
    },
    'request-id',
    {
      status: 'open',
      assigneeType: 'all',
      page: 1,
      sortBy: 'last_activity_at_desc',
    },
  );

describe('conversation reducer', () => {
  it('ignores outdated conversation updates', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 200,
    };

    const outdatedConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(state, updateConversation(outdatedConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(200);
  });

  it('ignores outdated conversations from list fetches', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 200,
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.fetchConversations.fulfilled(
        {
          conversations: [staleConversation],
          meta: {
            mineCount: 1,
            unassignedCount: 1,
            allCount: 1,
          },
        },
        'request-id',
        {
          status: 'open',
          assigneeType: 'all',
          page: 1,
          sortBy: 'last_activity_at_desc',
        },
      ),
    );

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(200);
  });

  it('keeps paginating while the server returns a full page', () => {
    const fullPage = Array.from({ length: CONVERSATIONS_PER_PAGE }, (_, index) => ({
      ...conversation,
      id: index + 1,
    }));

    // Real thunk flow always runs pending first; the fulfilled reducer only
    // applies when the fetch is still the active (latest) request.
    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(fullPage));

    expect(state.isAllConversationsFetched).toBe(false);
  });

  it('stops paginating on a partial page', () => {
    const partialPage = Array.from({ length: CONVERSATIONS_PER_PAGE - 1 }, (_, index) => ({
      ...conversation,
      id: index + 1,
    }));

    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(partialPage));

    expect(state.isAllConversationsFetched).toBe(true);
  });

  it('keeps paginating when meta.has_more is true even on a full page', () => {
    const fullPage = Array.from({ length: CONVERSATIONS_PER_PAGE }, (_, index) => ({
      ...conversation,
      id: index + 1,
    }));

    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(fullPage, { hasMore: true }));

    expect(state.isAllConversationsFetched).toBe(false);
  });

  it('stops paginating on meta.has_more=false even when the page is full', () => {
    const fullPage = Array.from({ length: CONVERSATIONS_PER_PAGE }, (_, index) => ({
      ...conversation,
      id: index + 1,
    }));

    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(fullPage, { hasMore: false }));

    expect(state.isAllConversationsFetched).toBe(true);
  });

  it('ignores a stale list response that lost the race with a newer fetch', () => {
    const partialPage = Array.from({ length: CONVERSATIONS_PER_PAGE - 1 }, (_, index) => ({
      ...conversation,
      id: index + 1,
    }));

    // A newer fetch supersedes the in-flight one; the stale response must not
    // touch pagination flags, meta or the entity pool.
    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-2', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(partialPage));

    expect(state.isAllConversationsFetched).toBe(false);
    expect(state.isLoadingConversations).toBe(true);
    expect(Object.keys(state.entities)).toHaveLength(0);
  });

  it('marks a failed list fetch as an error instead of an empty account', () => {
    let state = conversationReducer(
      undefined,
      conversationActions.fetchConversations.pending('request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchConversations.rejected(new Error('offline'), 'request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'last_activity_at_desc',
      }),
    );

    expect(state.isLoadingConversations).toBe(false);
    expect(state.error).not.toBeNull();
  });
});

describe('per-conversation message cache cap', () => {
  const buildMessage = (id: number, createdAt: number, status = MESSAGE_STATUS.SENT) =>
    ({
      id,
      createdAt,
      status,
      conversationId: conversation.id,
      messageType: 1,
      echoId: `echo-${id}`,
      content: `message ${id}`,
      attachments: [],
      senderId: 1,
      private: false,
    }) as unknown as Message;

  it('evicts the oldest messages once a conversation exceeds MAX_MESSAGES_PER_CONVERSATION', () => {
    let state = conversationReducer(undefined, addConversation({ ...conversation, messages: [] }));
    const total = MAX_MESSAGES_PER_CONVERSATION + 10;
    for (let index = 1; index <= total; index += 1) {
      state = conversationReducer(state, addOrUpdateMessage(buildMessage(index, index)));
    }

    const stored = state.entities[conversation.id]?.messages ?? [];
    expect(stored).toHaveLength(MAX_MESSAGES_PER_CONVERSATION);
    const ids = new Set(stored.map(message => message.id));
    // The oldest beyond the cap are gone; the newest are all kept.
    expect(ids.has(1)).toBe(false);
    expect(ids.has(10)).toBe(false);
    expect(ids.has(11)).toBe(true);
    expect(ids.has(total)).toBe(true);
  });

  it('never evicts failed or in-flight (progress) messages regardless of age', () => {
    const preseeded: Message[] = [
      buildMessage(1, 1, MESSAGE_STATUS.FAILED),
      buildMessage(2, 2, MESSAGE_STATUS.PROGRESS),
      ...Array.from({ length: MAX_MESSAGES_PER_CONVERSATION }, (_, index) =>
        buildMessage(index + 3, index + 3),
      ),
    ];
    let state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: preseeded }),
    );
    state = conversationReducer(
      state,
      addOrUpdateMessage(
        buildMessage(MAX_MESSAGES_PER_CONVERSATION + 3, MAX_MESSAGES_PER_CONVERSATION + 3),
      ),
    );

    const stored = state.entities[conversation.id]?.messages ?? [];
    // 2 protected (kept despite their age, even above the cap budget) + the 298
    // newest unprotected = the cap.
    expect(stored).toHaveLength(MAX_MESSAGES_PER_CONVERSATION);
    const ids = new Set(stored.map(message => message.id));
    expect(ids.has(1)).toBe(true);
    expect(ids.has(2)).toBe(true);
    // The oldest unprotected 'sent' messages are the eviction victims.
    expect(ids.has(3)).toBe(false);
    expect(ids.has(4)).toBe(false);
    expect(ids.has(5)).toBe(false);
    expect(ids.has(MAX_MESSAGES_PER_CONVERSATION + 3)).toBe(true);
  });

  it('keeps the just-fetched older page when trimming so scroll-up history still slides', () => {
    const base: Message[] = Array.from({ length: MAX_MESSAGES_PER_CONVERSATION }, (_, index) =>
      buildMessage(index + 1, index + 1),
    );
    let state = conversationReducer(
      undefined,
      addConversation({ ...conversation, messages: base }),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchPreviousMessages.pending('req-older', {
        conversationId: conversation.id,
        beforeId: 1,
      }),
    );
    const olderPage: Message[] = Array.from({ length: 20 }, (_, index) =>
      buildMessage(10000 + index, -(index + 1)),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchPreviousMessages.fulfilled(
        {
          messages: olderPage,
          conversationId: conversation.id,
          meta: { mineCount: 0, unassignedCount: 0, allCount: 0 },
        } as unknown as MessagesResponse,
        'req-older',
        { conversationId: conversation.id, beforeId: 1 },
      ),
    );

    const stored = state.entities[conversation.id]?.messages ?? [];
    expect(stored).toHaveLength(MAX_MESSAGES_PER_CONVERSATION);
    const ids = new Set(stored.map(message => message.id));
    // The fresh page survives (protected for this action) — evicting it would
    // pin beforeId and re-request the same page on every scroll-up.
    expect(ids.has(10000)).toBe(true);
    expect(ids.has(10019)).toBe(true);
    // The cap is honored by evicting the oldest previously-held messages.
    expect(ids.has(1)).toBe(false);
    expect(ids.has(20)).toBe(false);
    expect(ids.has(21)).toBe(true);
    expect(ids.has(MAX_MESSAGES_PER_CONVERSATION)).toBe(true);
  });

  it('updates unreadCount and agentLastSeenAt when markMessageRead fulfills', () => {
    const unreadConversation = {
      ...conversation,
      unreadCount: 4,
      agentLastSeenAt: 100,
    };
    let state = conversationReducer(undefined, addConversation(unreadConversation));

    state = conversationReducer(
      state,
      conversationActions.markMessageRead.fulfilled(
        {
          conversationId: unreadConversation.id,
          unreadCount: 0,
          agentLastSeenAt: 200,
        },
        'request-id',
        { conversationId: unreadConversation.id },
      ),
    );

    expect(state.entities[unreadConversation.id]?.unreadCount).toBe(0);
    expect(state.entities[unreadConversation.id]?.agentLastSeenAt).toBe(200);
  });

  it('updates unreadCount and agentLastSeenAt when markMessagesUnread fulfills', () => {
    const readConversation = {
      ...conversation,
      unreadCount: 0,
      agentLastSeenAt: 200,
    };
    let state = conversationReducer(undefined, addConversation(readConversation));

    state = conversationReducer(
      state,
      conversationActions.markMessagesUnread.fulfilled(
        {
          conversationId: readConversation.id,
          unreadCount: 3,
          agentLastSeenAt: 150,
        },
        'request-id',
        { conversationId: readConversation.id },
      ),
    );

    expect(state.entities[readConversation.id]?.unreadCount).toBe(3);
    expect(state.entities[readConversation.id]?.agentLastSeenAt).toBe(150);
  });
});
