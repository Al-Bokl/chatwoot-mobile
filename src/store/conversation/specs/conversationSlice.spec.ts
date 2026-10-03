import conversationReducer, {
  addConversation,
  updateConversation,
  CONVERSATIONS_PER_PAGE,
} from '../conversationSlice';
import { conversation } from './conversationMockData';
import { conversationActions } from '../conversationActions';

const fetchFulfilledWith = (conversations: (typeof conversation)[]) =>
  conversationActions.fetchConversations.fulfilled(
    {
      conversations,
      meta: {
        mineCount: 0,
        unassignedCount: 0,
        allCount: 0,
      },
    },
    'request-id',
    {
      status: 'open',
      assigneeType: 'all',
      page: 1,
      sortBy: 'latest',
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

  it('keeps resolved status while merging same-second updates after status toggle', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
      labels: ['billing'],
      priority: 'high' as const,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );
    state = conversationReducer(state, updateConversation(staleConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.updatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.labels).toEqual(['billing']);
    expect(state.entities[conversation.id]?.priority).toBe('high');
  });

  it('keeps the status guard after same-second server confirmation', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const serverConfirmation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 100,
      labels: ['confirmed'],
    };

    const staleConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
      labels: ['stale'],
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );

    state = conversationReducer(state, updateConversation(serverConfirmation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
    expect(state.entities[conversation.id]?.labels).toEqual(['confirmed']);

    state = conversationReducer(state, updateConversation(staleConversation));

    expect(state.entities[conversation.id]?.status).toBe('resolved');
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
    expect(state.entities[conversation.id]?.labels).toEqual(['stale']);
  });

  it('accepts equal-timestamp status updates that are not stale pre-toggle echoes', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const serverConversation = {
      ...conversation,
      status: 'pending' as const,
      updatedAt: 100,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );

    state = conversationReducer(state, updateConversation(serverConversation));

    expect(state.entities[conversation.id]?.status).toBe('pending');
    expect(state.entities[conversation.id]?.updatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBe(100);
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBe('open');
  });

  it('accepts newer server status updates after a local status toggle', () => {
    const initialConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 100,
    };

    const newerConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 201,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(
      state,
      conversationActions.toggleConversationStatus.fulfilled(
        {
          conversationId: conversation.id,
          currentStatus: 'resolved',
          snoozedUntil: null,
        },
        'request-id',
        {
          conversationId: conversation.id,
          payload: { status: 'resolved', snoozed_until: null },
        },
      ),
    );
    state = conversationReducer(state, updateConversation(newerConversation));

    expect(state.entities[conversation.id]?.status).toBe('open');
    expect(state.entities[conversation.id]?.updatedAt).toBe(201);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBeUndefined();
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBeUndefined();
  });

  it('does not let client-clock local markers block server status updates', () => {
    const initialConversation = {
      ...conversation,
      status: 'resolved' as const,
      updatedAt: 100,
      localStatusUpdatedAt: Date.now(),
    };

    const serverConversation = {
      ...conversation,
      status: 'open' as const,
      updatedAt: 101,
    };

    let state = conversationReducer(undefined, addConversation(initialConversation));
    state = conversationReducer(state, updateConversation(serverConversation));

    expect(state.entities[conversation.id]?.status).toBe('open');
    expect(state.entities[conversation.id]?.updatedAt).toBe(101);
    expect(state.entities[conversation.id]?.localStatusUpdatedAt).toBeUndefined();
    expect(state.entities[conversation.id]?.localStatusPreviousStatus).toBeUndefined();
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
          sortBy: 'latest',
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
        sortBy: 'latest',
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
        sortBy: 'latest',
      }),
    );
    state = conversationReducer(state, fetchFulfilledWith(partialPage));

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
        sortBy: 'latest',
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
        sortBy: 'latest',
      }),
    );
    state = conversationReducer(
      state,
      conversationActions.fetchConversations.rejected(new Error('offline'), 'request-id', {
        status: 'open',
        assigneeType: 'all',
        page: 1,
        sortBy: 'latest',
      }),
    );

    expect(state.isLoadingConversations).toBe(false);
    expect(state.error).not.toBeNull();
  });
});
