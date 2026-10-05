import { createAsyncThunk } from '@reduxjs/toolkit';
import { ConversationService } from './conversationService';
import type {
  ConversationResponse,
  ConversationPayload,
  ApiErrorResponse,
  MessagesPayload,
  MessagesResponse,
  ConversationListResponse,
  MarkMessagesUnreadPayload,
  MarkMessageReadPayload,
  MarkMessageReadOrUnreadResponse,
  DeleteMessagePayload,
  DeleteMessageAPIResponse,
  TypingPayload,
  SendMessageAPIResponse,
  SendMessagePayload,
  TranslateMessagePayload,
  TranslateMessageAPIResponse,
  PendingMessage,
  ForwardMessagePayload,
  ForwardMessageAPIResponse,
  ForwardDestinationFailure,
} from './conversationTypes';
import { AxiosError } from 'axios';
import { MESSAGE_STATUS } from '@/constants';
import type { Message } from '@/types';
import {
  buildCreatePayload,
  createPendingMessage,
  hasMessageFailedWithExternalError,
} from '@/utils/messageUtils';
import { transformMessage } from '@/utils/camelCaseKeys';
import type { RootState } from '@/store';
import { Platform } from 'react-native';

const getSendMessageContentType = (file?: SendMessagePayload['file']) => {
  if (!file) return 'application/json';
  return Platform.OS === 'ios' ? file.type : 'multipart/form-data';
};

export const conversationActions = {
  fetchConversations: createAsyncThunk<ConversationListResponse, ConversationPayload>(
    'conversations/fetchConversations',
    async (payload, { rejectWithValue }) => {
      try {
        return await ConversationService.getConversations(payload);
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
  ),
  fetchConversation: createAsyncThunk<ConversationResponse, number>(
    'conversations/fetchConversation',
    async (conversationId, { rejectWithValue }) => {
      try {
        return await ConversationService.fetchConversation(conversationId);
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
  ),
  fetchPreviousMessages: createAsyncThunk<MessagesResponse, MessagesPayload>(
    'conversations/fetchPreviousMessages',
    async (payload, { rejectWithValue }) => {
      try {
        return await ConversationService.fetchPreviousMessages(payload);
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
  ),
  sendMessage: createAsyncThunk<SendMessageAPIResponse, SendMessagePayload>(
    'conversations/sendMessage',
    async (sendMessagePayload, { dispatch, getState, rejectWithValue }) => {
      const { conversationId } = sendMessagePayload;
      const pendingMessage = createPendingMessage(sendMessagePayload);
      // Mirrors the web's read-on-reply: only a public reply to a conversation
      // that was actually unread persists read state (update_last_seen).
      // Private notes never mark the conversation read.
      const hadUnread =
        ((getState() as RootState).conversations.entities[conversationId]?.unreadCount ?? 0) > 0;

      try {
        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...pendingMessage,
            status: MESSAGE_STATUS.PROGRESS,
          },
        });
        const payload = buildCreatePayload(pendingMessage);
        const { file } = sendMessagePayload;
        const contentType = getSendMessageContentType(file);

        const response = await ConversationService.sendMessage(conversationId, payload, {
          headers: {
            'Content-Type': contentType,
          },
        });

        const camelCaseMessage = transformMessage(response);

        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...camelCaseMessage,
            status: MESSAGE_STATUS.SENT,
          },
        });
        if (!sendMessagePayload.private && hadUnread) {
          dispatch(conversationActions.markMessageRead({ conversationId }));
        }
        return response;
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        const errorMessage = response?.data?.errors?.[0];
        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...pendingMessage,
            meta: {
              error: errorMessage,
            },
            status: MESSAGE_STATUS.FAILED,
          },
        });
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
  ),
  retryMessage: createAsyncThunk<SendMessageAPIResponse, Message>(
    'conversations/retryMessage',
    async (failedMessage, { dispatch, getState, rejectWithValue }) => {
      const { conversationId, id } = failedMessage;
      // Same read-on-reply rule as sendMessage: a retried note never marks the
      // conversation read, and a read conversation stays read.
      const hadUnread =
        ((getState() as RootState).conversations.entities[conversationId]?.unreadCount ?? 0) > 0;

      try {
        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...failedMessage,
            status: MESSAGE_STATUS.PROGRESS,
          },
        });

        // A message that reached the server and failed to deliver is retried through the retry
        // endpoint. One that never left the app is created again from the stored pending message.
        let response: SendMessageAPIResponse;
        if (hasMessageFailedWithExternalError(failedMessage)) {
          response = await ConversationService.retryMessage({ conversationId, messageId: id });
        } else {
          const pendingMessage = failedMessage as unknown as PendingMessage;
          const payload = buildCreatePayload(pendingMessage);
          response = await ConversationService.sendMessage(conversationId, payload, {
            headers: {
              'Content-Type': getSendMessageContentType(pendingMessage.file),
            },
          });
        }

        const camelCaseMessage = transformMessage(response);

        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...camelCaseMessage,
            status: MESSAGE_STATUS.SENT,
          },
        });
        if (!failedMessage.private && hadUnread) {
          dispatch(conversationActions.markMessageRead({ conversationId }));
        }
        return response;
      } catch (error) {
        const { response } = error as AxiosError<ApiErrorResponse>;
        const errorMessage = response?.data?.errors?.[0];
        dispatch({
          type: 'conversation/addOrUpdateMessage',
          payload: {
            ...failedMessage,
            meta: {
              error: errorMessage,
            },
            status: MESSAGE_STATUS.FAILED,
          },
        });
        if (!response) {
          throw error;
        }
        return rejectWithValue(response.data);
      }
    },
  ),
  markMessagesUnread: createAsyncThunk<
    MarkMessageReadOrUnreadResponse,
    MarkMessagesUnreadPayload,
    { rejectValue: ApiErrorResponse }
  >('conversations/markMessagesUnread', async (payload, { rejectWithValue }) => {
    try {
      return await ConversationService.markMessagesUnread(payload);
    } catch (error) {
      const { response } = error as AxiosError<ApiErrorResponse>;
      if (!response) {
        throw error;
      }
      return rejectWithValue(response.data);
    }
  }),
  markMessageRead: createAsyncThunk<
    MarkMessageReadOrUnreadResponse,
    MarkMessageReadPayload,
    { rejectValue: ApiErrorResponse }
  >('conversations/markMessageRead', async (payload, { rejectWithValue }) => {
    try {
      return await ConversationService.markMessageRead(payload);
    } catch (error) {
      const { response } = error as AxiosError<ApiErrorResponse>;
      if (!response) {
        throw error;
      }
      return rejectWithValue(response.data);
    }
  }),
  deleteMessage: createAsyncThunk<DeleteMessageAPIResponse, DeleteMessagePayload>(
    'conversations/deleteMessage',
    async (payload, { rejectWithValue }) => {
      return await ConversationService.deleteMessage(payload);
    },
  ),
  toggleTyping: createAsyncThunk<void, TypingPayload>(
    'conversations/toggleTyping',
    async (payload, { rejectWithValue }) => {
      return await ConversationService.toggleTyping(payload);
    },
  ),
  translateMessage: createAsyncThunk<
    TranslateMessageAPIResponse & {
      conversationId: number;
      messageId: number;
      targetLanguage: string;
    },
    TranslateMessagePayload
  >('conversations/translateMessage', async (payload, { rejectWithValue }) => {
    try {
      const response = await ConversationService.translateMessage(payload);
      return {
        ...response,
        conversationId: payload.conversationId,
        messageId: payload.messageId,
        targetLanguage: payload.targetLanguage,
      };
    } catch (error) {
      const { response } = error as AxiosError<ApiErrorResponse>;
      if (!response) {
        throw error;
      }
      return rejectWithValue(response.data);
    }
  }),
  forwardMessage: createAsyncThunk<
    {
      forwardedMessages: Message[];
      failed: ForwardDestinationFailure[];
      sourceConversationId: number;
    },
    ForwardMessagePayload
  >('conversations/forwardMessage', async (payload, { dispatch, rejectWithValue }) => {
    try {
      const response: ForwardMessageAPIResponse = await ConversationService.forwardMessage(payload);
      // Insert the created messages into their destination conversations when loaded, the same
      // way live messages arriving over ActionCable are upserted.
      (response.forwarded as Message[]).forEach(message => {
        dispatch({ type: 'conversation/addOrUpdateMessage', payload: message });
      });
      return {
        forwardedMessages: response.forwarded as Message[],
        failed: response.failed,
        sourceConversationId: payload.conversationId,
      };
    } catch (error) {
      const { response } = error as AxiosError<ApiErrorResponse>;
      if (!response) {
        throw error;
      }
      return rejectWithValue(response.data);
    }
  }),
};
