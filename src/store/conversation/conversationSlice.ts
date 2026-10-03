import { createSlice, createEntityAdapter, PayloadAction } from '@reduxjs/toolkit';
import { Conversation } from '@/types/Conversation';
import { conversationActions } from './conversationActions';
import { findPendingMessageIndex } from '@/utils/conversationUtils';

import { MESSAGE_TYPES } from '@/constants';
import { Message } from '@/types/Message';
import { PendingMessage } from './conversationTypes';

export interface ConversationState {
  meta: {
    mineCount: number;
    unassignedCount: number;
    allCount: number;
  };
  error: string | null;
  isLoadingConversations: boolean;
  isLoadingMessages: boolean;
  isAllConversationsFetched: boolean;
  isAllMessagesFetched: boolean;
  // Whether all messages newer than the loaded set are fetched. False only after
  // a search jump, which loads a window that may sit before the latest messages.
  isAllNewerMessagesFetched: boolean;
  isConversationFetching: boolean;
  isChangingConversationStatus: boolean;
  // Request-id fencing: only the most recent list fetch may apply its payload, so
  // a stale page from an abandoned filter can't corrupt pagination flags or meta.
  activeListRequestId: string | null;
  // Only the conversation currently being viewed may move the global message
  // pagination flags; a late response for another conversation still merges its
  // messages into that conversation's entity, but can't corrupt the open one.
  activeMessagesConversationId: number | null;
  // Set when the open conversation's messages fail to load; the chat screen
  // renders a retry affordance instead of a silent empty thread.
  messagesError: string | null;
}

// The conversations API paginates at CONVERSATION_RESULTS_PER_PAGE (backend default 25).
export const CONVERSATIONS_PER_PAGE = 25;

export const conversationAdapter = createEntityAdapter<Conversation>();

const initialState = conversationAdapter.getInitialState<ConversationState>({
  meta: {
    mineCount: 0,
    unassignedCount: 0,
    allCount: 0,
  },
  error: null,
  isLoadingConversations: false,
  isAllConversationsFetched: false,
  isLoadingMessages: false,
  isAllMessagesFetched: false,
  isAllNewerMessagesFetched: true,
  isConversationFetching: false,
  isChangingConversationStatus: false,
  activeListRequestId: null,
  activeMessagesConversationId: null,
  messagesError: null,
});

const isOutdatedConversationUpdate = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  const existingUpdatedAt = existingConversation?.updatedAt;
  const incomingUpdatedAt = incomingConversation.updatedAt;

  return (
    typeof existingUpdatedAt === 'number' &&
    typeof incomingUpdatedAt === 'number' &&
    incomingUpdatedAt < existingUpdatedAt
  );
};

const shouldKeepLocalStatusMarker = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  const localStatusUpdatedAt = existingConversation?.localStatusUpdatedAt;
  const existingUpdatedAt = existingConversation?.updatedAt;
  const incomingUpdatedAt = incomingConversation.updatedAt;

  return (
    typeof localStatusUpdatedAt === 'number' &&
    typeof existingUpdatedAt === 'number' &&
    typeof incomingUpdatedAt === 'number' &&
    localStatusUpdatedAt === existingUpdatedAt &&
    incomingUpdatedAt <= localStatusUpdatedAt
  );
};

const shouldPreserveLocalStatus = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  return (
    shouldKeepLocalStatusMarker(existingConversation, incomingConversation) &&
    existingConversation?.status !== incomingConversation.status &&
    existingConversation?.localStatusPreviousStatus === incomingConversation.status
  );
};

const preserveLocalStatus = (
  existingConversation: Conversation | undefined,
  incomingConversation: Conversation,
) => {
  if (!existingConversation) {
    return { ...incomingConversation };
  }

  if (!shouldKeepLocalStatusMarker(existingConversation, incomingConversation)) {
    return {
      ...incomingConversation,
      localStatusUpdatedAt: undefined,
      localStatusPreviousStatus: undefined,
    };
  }

  if (!shouldPreserveLocalStatus(existingConversation, incomingConversation)) {
    return {
      ...incomingConversation,
      localStatusUpdatedAt: existingConversation?.localStatusUpdatedAt,
      localStatusPreviousStatus: existingConversation?.localStatusPreviousStatus,
    };
  }

  return {
    ...incomingConversation,
    status: existingConversation.status,
    snoozedUntil: existingConversation.snoozedUntil,
    localStatusUpdatedAt: existingConversation.localStatusUpdatedAt,
    localStatusPreviousStatus: existingConversation.localStatusPreviousStatus,
  };
};

const conversationSlice = createSlice({
  name: 'conversation',
  initialState,
  reducers: {
    clearAllConversations: conversationAdapter.removeAll,
    addConversation: (state, action) => {
      const conversation = action.payload;
      conversationAdapter.addOne(state, conversation);
    },
    updateConversation: (state, action) => {
      const conversation = action.payload as Conversation;
      const conversationIds = conversationAdapter.getSelectors().selectIds(state);
      if (conversationIds.includes(conversation.id)) {
        const existingConversation = state.entities[conversation.id];
        if (isOutdatedConversationUpdate(existingConversation, conversation)) {
          return;
        }

        const { messages, ...conversationAttributes } = preserveLocalStatus(
          existingConversation,
          conversation,
        );
        conversationAdapter.updateOne(state, {
          id: conversation.id,
          changes: conversationAttributes,
        });
      } else {
        conversationAdapter.addOne(state, conversation);
      }
    },
    addOrUpdateMessage: (state, action) => {
      const message = action.payload as PendingMessage | Message;

      const { conversationId } = message;
      if (!conversationId) {
        return;
      }

      const conversation = state.entities[conversationId];

      // If the conversation is not present in the store, we don't need to add the message
      if (!conversation) {
        return;
      }
      // If the message type is incoming, set the can reply to true
      if (message.messageType === MESSAGE_TYPES.INCOMING) {
        conversation.canReply = true;
      }
      // Check message is already present in the conversation
      const pendingMessageIndex = findPendingMessageIndex(conversation, message);
      if (pendingMessageIndex !== -1) {
        conversation.messages[pendingMessageIndex] = message as Message;
      }
      // If the message is not present in the conversation, add it
      else {
        conversation.messages.push(message as Message);
      }
      conversation.timestamp = message.createdAt;
      // Only overwrite the unread count when the payload actually carries it — a
      // payload without the nested conversation must not silently clear unread.
      const incomingUnreadCount = (message as Message).conversation?.unreadCount;
      if (incomingUnreadCount != null) {
        conversation.unreadCount = incomingUnreadCount;
      }
    },
    updateConversationLastActivity: (state, action) => {
      const { conversationId, lastActivityAt } = action.payload;
      const conversation = state.entities[conversationId];
      if (!conversation || lastActivityAt == null) {
        return;
      }
      conversation.lastActivityAt = lastActivityAt;
    },
    // Local read-while-viewing: opening the conversation clears its unread state
    // client-side (the Unread list stops showing it) while the server-side read
    // state still persists only via update_last_seen, matching the fork's
    // read-on-reply design. Mirrors the web dashboard's markMessagesReadLocally.
    clearLocalUnreadCount: (state, action: PayloadAction<number>) => {
      const conversation = state.entities[action.payload];
      if (conversation) {
        conversation.unreadCount = 0;
      }
    },
  },
  extraReducers: builder => {
    builder
      .addCase(conversationActions.fetchConversations.pending, (state, action) => {
        state.error = null;
        state.isLoadingConversations = true;
        state.activeListRequestId = action.meta.requestId;
      })
      .addCase(conversationActions.fetchConversations.fulfilled, (state, { payload, meta }) => {
        // Stale-response fencing: a page fetched under a since-replaced filter (or a
        // superseded refresh) must not upsert its rows or overwrite the pagination
        // flags/meta of the current view.
        if (meta.requestId !== state.activeListRequestId) {
          return;
        }
        const { conversations, meta: responseMeta } = payload;
        if (meta.arg.replaceExisting) {
          conversationAdapter.removeAll(state);
        }
        const conversationsToUpsert = conversations.filter(
          conversation =>
            !isOutdatedConversationUpdate(state.entities[conversation.id], conversation),
        );
        conversationAdapter.upsertMany(
          state,
          conversationsToUpsert.map(conversation =>
            preserveLocalStatus(state.entities[conversation.id], conversation),
          ),
        );
        state.isLoadingConversations = false;
        state.isAllConversationsFetched = conversations.length < CONVERSATIONS_PER_PAGE || false;
        state.meta = responseMeta;
        state.error = null;
      })
      .addCase(conversationActions.fetchConversations.rejected, (state, { error, meta }) => {
        // A stale request's rejection must not flag the current view as failed.
        if (meta.requestId !== state.activeListRequestId) {
          return;
        }
        state.isLoadingConversations = false;
        if (error.name === 'CanceledError') {
          return;
        }
        // A failed fetch must be visible: an empty list otherwise renders as the
        // "no conversations" empty state, indistinguishable from an empty account.
        state.error = 'Unable to load conversations';
      })
      .addCase(conversationActions.fetchConversation.pending, state => {
        state.error = null;
        state.isConversationFetching = true;
      })
      .addCase(conversationActions.fetchConversation.fulfilled, (state, { payload }) => {
        const { conversation } = payload;
        if (isOutdatedConversationUpdate(state.entities[conversation.id], conversation)) {
          state.isConversationFetching = false;
          return;
        }

        conversationAdapter.upsertOne(
          state,
          preserveLocalStatus(state.entities[conversation.id], conversation),
        );
        state.isConversationFetching = false;
        state.isAllMessagesFetched = false;
      })
      .addCase(conversationActions.fetchConversation.rejected, (state, action) => {
        // Ignore responses fenced during an account switch; a fresh fetch is already running.
        if (action.error?.name === 'CanceledError') {
          return;
        }
        state.isConversationFetching = false;
        state.error = state.error || 'Unable to load conversation';
      })
      .addCase(conversationActions.fetchPreviousMessages.pending, (state, action) => {
        state.isLoadingMessages = true;
        state.activeMessagesConversationId = action.meta.arg.conversationId;
        state.messagesError = null;
      })
      .addCase(conversationActions.fetchPreviousMessages.fulfilled, (state, action) => {
        const { messages, conversationId, meta: responseMeta } = action.payload;
        if (!state.entities[conversationId]) {
          return;
        }
        const conversation = state.entities[conversationId];
        const { afterId, beforeId, resetMessages } = action.meta.arg;
        // The messages themselves are entity-scoped and safe to merge from any
        // in-flight fetch (dedup protects against overlaps). Only the GLOBAL
        // pagination flags are fenced to the conversation currently on screen, so
        // a late response for conversation A can't block or double-fire B's
        // pagination or overwrite its meta.
        const isForActiveConversation = conversationId === state.activeMessagesConversationId;

        if (resetMessages) {
          // Search navigation: replace the list with the target + older window so
          // there is no gap with previously loaded messages. Newer messages are
          // fetched separately and paged in on scroll-down.
          conversation.messages = [...messages].sort((a, b) => b.createdAt - a.createdAt);
          if (isForActiveConversation) {
            state.isAllMessagesFetched = messages.length < 20;
            state.isAllNewerMessagesFetched = false;
          }
        } else if (afterId != null) {
          // Load newer: merge, dedupe, sort newest-first.
          const existingIds = new Set(conversation.messages.map(m => m.id));
          const newMessages = messages.filter(m => !existingIds.has(m.id));
          conversation.messages.push(...newMessages);
          conversation.messages.sort((a, b) => b.createdAt - a.createdAt);
          if (isForActiveConversation) {
            state.isAllNewerMessagesFetched = messages.length < 20;
          }
        } else {
          // First load or older pagination: prepend older messages (deduped — a
          // double-fired onEndReached or a racing realtime insert must not
          // duplicate rows).
          const existingIds = new Set(conversation.messages.map(m => m.id));
          const newMessages = messages.filter(m => !existingIds.has(m.id));
          conversation.messages.unshift(...newMessages);
          if (isForActiveConversation) {
            state.isAllMessagesFetched = messages.length < 20 || false;
            // A first load (no beforeId) lands on the latest messages.
            if (beforeId == null) {
              state.isAllNewerMessagesFetched = true;
            }
          }
        }

        conversation.meta = {
          ...conversation.meta,
          ...responseMeta,
        };
        if (isForActiveConversation) {
          state.isLoadingMessages = false;
        }
      })
      .addCase(conversationActions.fetchPreviousMessages.rejected, (state, action) => {
        if (action.meta.arg.conversationId === state.activeMessagesConversationId) {
          state.isLoadingMessages = false;
          if (action.error?.name !== 'CanceledError') {
            state.messagesError = 'Unable to load messages';
          }
        }
      })
      .addCase(conversationActions.toggleConversationStatus.pending, (state, action) => {
        state.isChangingConversationStatus = true;
      })
      .addCase(conversationActions.toggleConversationStatus.fulfilled, (state, { payload }) => {
        const { conversationId, currentStatus, snoozedUntil } = payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.localStatusPreviousStatus = conversation.status;
        conversation.status = currentStatus;
        conversation.snoozedUntil = snoozedUntil;
        conversation.localStatusUpdatedAt = conversation.updatedAt;
        state.isChangingConversationStatus = false;
      })
      .addCase(conversationActions.toggleConversationStatus.rejected, state => {
        state.isChangingConversationStatus = false;
      })
      .addCase(conversationActions.muteConversation.fulfilled, (state, action) => {
        const { conversationId } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.muted = true;
      })
      .addCase(conversationActions.unmuteConversation.fulfilled, (state, action) => {
        const { conversationId } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.muted = false;
      })
      .addCase(conversationActions.markMessagesUnread.fulfilled, (state, action) => {
        const { conversationId, unreadCount, agentLastSeenAt } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.unreadCount = unreadCount;
        conversation.agentLastSeenAt = agentLastSeenAt;
      })
      .addCase(conversationActions.markMessageRead.fulfilled, (state, action) => {
        const { conversationId, agentLastSeenAt, unreadCount } = action.payload;
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        conversation.unreadCount = unreadCount;
        conversation.agentLastSeenAt = agentLastSeenAt;
      })
      .addCase(conversationActions.translateMessage.fulfilled, (state, action) => {
        const { conversationId, messageId, targetLanguage, content } = action.payload;
        if (!content) {
          return;
        }
        const conversation = state.entities[conversationId];
        if (!conversation) {
          return;
        }
        const messageIndex = conversation.messages.findIndex(m => m.id === messageId);
        if (messageIndex !== -1) {
          const message = conversation.messages[messageIndex];
          const existing =
            message.contentAttributes ?? ({} as NonNullable<Message['contentAttributes']>);
          conversation.messages[messageIndex] = {
            ...message,
            contentAttributes: {
              ...existing,
              translations: {
                ...existing.translations,
                [targetLanguage]: content,
              },
            },
          };
        }
      });
  },
});

export const {
  clearAllConversations,
  updateConversation,
  updateConversationLastActivity,
  addOrUpdateMessage,
  addConversation,
  clearLocalUnreadCount,
} = conversationSlice.actions;

export default conversationSlice.reducer;
