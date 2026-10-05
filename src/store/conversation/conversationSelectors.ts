import { createDraftSafeSelector, createSelector } from '@reduxjs/toolkit';
import type { RootState } from '@/store';
import { conversationAdapter } from './conversationSlice';
import { FilterState } from '@/store/conversation/conversationFilterSlice';
import { CONVERSATION_PRIORITY_ORDER } from '@/constants';
import { shouldApplyFilters } from '@/utils/conversationUtils';
import type { Conversation } from '@/types';
import { MESSAGE_TYPES } from '@/constants';

const selectConversationsState = (state: RootState) => state.conversations;

export const {
  selectAll: selectAllConversations,
  selectById: selectConversationById,
  selectIds: selectConversationIds,
} = conversationAdapter.getSelectors<RootState>(selectConversationsState);

export const selectConversationsLoading = createSelector(
  selectConversationsState,
  state => state.isLoadingConversations,
);

export const selectConversationError = createSelector(
  selectConversationsState,
  state => state.error,
);

export const selectConversationFetching = createSelector(
  selectConversationsState,
  state => state.isConversationFetching,
);

export const selectIsAllConversationsFetched = createSelector(
  selectConversationsState,
  state => state.isAllConversationsFetched,
);

export const selectIsAllMessagesFetched = createSelector(
  selectConversationsState,
  state => state.isAllMessagesFetched,
);

export const selectIsAllNewerMessagesFetched = createSelector(
  selectConversationsState,
  state => state.isAllNewerMessagesFetched,
);

export const selectIsLoadingMessages = createSelector(
  selectConversationsState,
  state => state.isLoadingMessages,
);

export const selectMessagesError = createSelector(
  selectConversationsState,
  state => state.messagesError,
);

export const getFilteredConversations = createDraftSafeSelector(
  [
    // The adapter's selectAll maps ids to a fresh array on every call, which
    // defeats reference-equality memoization: this filter+sort then reran (and
    // handed the list a fresh array) on every store dispatch — heartbeats,
    // typing events, presence updates — not just on conversation changes.
    // Ids + the entities map are stable across unrelated updates, so the
    // computation only reruns when the conversation pool itself changes.
    selectConversationIds,
    (state: RootState) => selectConversationsState(state).entities,
    (_, filters: FilterState) => filters,
    (_, __, userId: number | undefined) => userId,
  ],
  (ids, entities, filters, userId) => {
    const { assignee_type: assigneeType, sort_by: sortBy } = filters;
    let sortType = filters.sort_by; // Create mutable variable

    type SortComparator = {
      last_activity_at_desc: (a: Conversation, b: Conversation) => number;
      created_at_asc: (a: Conversation, b: Conversation) => number;
      priority_desc: (a: Conversation, b: Conversation) => number;
    };

    const comparator: SortComparator = {
      last_activity_at_desc: (a, b) => b.lastActivityAt - a.lastActivityAt,
      created_at_asc: (a, b) => a.createdAt - b.createdAt,
      priority_desc: (a, b) => {
        const priorityA = a.priority || 'low';
        const priorityB = b.priority || 'low';
        return CONVERSATION_PRIORITY_ORDER[priorityA] - CONVERSATION_PRIORITY_ORDER[priorityB];
      },
    };

    // Type guard to ensure sortBy is a valid key of comparator
    const isValidSortBy = (sort: string): sort is keyof SortComparator => {
      return sort in comparator;
    };

    if (!isValidSortBy(sortBy)) {
      // Default to 'last_activity_at_desc' if invalid sortBy
      sortType = 'last_activity_at_desc';
    }

    // Ids can outlive their record, so entries without one are dropped before
    // sorting. The copy keeps the sort off the memoized ids array.
    const sortedConversations = ids.map(id => entities[id]).filter(Boolean);
    const sortFn = comparator[sortType as keyof SortComparator];
    sortedConversations.sort(sortFn);

    // Single pass: status/inbox/assignee checks share one iteration instead of a
    // sort pass plus one filter pass per assignee branch over the full pool.
    if (assigneeType === 'me') {
      return sortedConversations.filter(conversation => {
        const assignee = conversation.meta?.assignee;
        return !!assignee && assignee.id === userId && shouldApplyFilters(conversation, filters);
      });
    }
    if (assigneeType === 'unassigned') {
      return sortedConversations.filter(conversation => {
        return !conversation.meta?.assignee && shouldApplyFilters(conversation, filters);
      });
    }

    return sortedConversations.filter(conversation => shouldApplyFilters(conversation, filters));
  },
);

export const getMessagesByConversationId = createDraftSafeSelector(
  [
    // Subscribe to the messages array only: recompute when messages change, not
    // when an unrelated entity field (unreadCount, timestamp, meta) does.
    (state: RootState, params: { conversationId: number }) =>
      selectConversationById(state, params.conversationId)?.messages,
  ],
  messages => {
    if (!messages) {
      return [];
    }
    // Newest-first, deduped by id with a Set (a findIndex scan per message made
    // this O(n²) on every open-conversation entity change).
    const seenIds = new Set<number>();
    return [...messages]
      .sort((a, b) => a.createdAt - b.createdAt)
      .reverse()
      .filter(message => {
        if (seenIds.has(message.id)) {
          return false;
        }
        seenIds.add(message.id);
        return true;
      });
  },
);

export const getLastEmailInSelectedChat = createDraftSafeSelector(
  [
    (state: RootState, params: { conversationId: number }) =>
      selectConversationById(state, params.conversationId),
  ],
  conversation => {
    if (!conversation) {
      return null;
    }
    const lastEmail = [...conversation.messages].reverse().find(message => {
      const { contentAttributes = {}, messageType } = message;
      const { email = {} } = (contentAttributes || {}) as { email?: { from?: string } };
      const isIncomingOrOutgoing =
        messageType === MESSAGE_TYPES.OUTGOING || messageType === MESSAGE_TYPES.INCOMING;
      if (email.from && isIncomingOrOutgoing) {
        return true;
      }
      return false;
    });
    return lastEmail;
  },
);
