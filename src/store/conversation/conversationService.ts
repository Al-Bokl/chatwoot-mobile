import { apiService } from '@/services/APIService';
import type {
  ConversationPayload,
  MessagesPayload,
  MessagesAPIResponse,
  MessageBuilderPayload,
  SendMessageAPIResponse,
  ConversationListAPIResponse,
  ConversationAPIResponse,
  MarkMessagesUnreadPayload,
  MarkMessagesUnreadAPIResponse,
  MarkMessageReadPayload,
  MarkMessageReadAPIResponse,
  DeleteMessagePayload,
  DeleteMessageAPIResponse,
  TypingPayload,
  ConversationListResponse,
  MessagesResponse,
  ConversationResponse,
  MarkMessageReadOrUnreadResponse,
  TranslateMessagePayload,
  TranslateMessageAPIResponse,
  RetryMessagePayload,
  ForwardMessagePayload,
  ForwardMessageAPIResponse,
} from './conversationTypes';

import {
  transformConversation,
  transformConversationListMeta,
  transformMessage,
  transformConversationMeta,
} from '@/utils/camelCaseKeys';
import type { AxiosRequestConfig } from 'axios';

export class ConversationService {
  static async getConversations(payload: ConversationPayload): Promise<ConversationListResponse> {
    const { status, assigneeType, page, sortBy, inboxId = 0, unread } = payload;

    const params = {
      inbox_id: inboxId || null,
      assignee_type: assigneeType,
      status: status,
      page: page,
      sort_by: sortBy,
      unread,
    };
    const response = await apiService.get<ConversationListAPIResponse>('conversations', {
      params,
      // The list is the heaviest authenticated endpoint (payload caches for a
      // full page of conversations); the 20s instance default is tight enough
      // that a slow response silently freezes the list on its persisted
      // snapshot. Give it explicit headroom.
      timeout: 60000,
    });
    const {
      data: { payload: conversations, meta },
    } = response.data;
    const transformedResponse: ConversationListResponse = {
      conversations: conversations.map(transformConversation),
      meta: transformConversationListMeta(meta),
    };
    return transformedResponse;
  }

  static async fetchConversation(conversationId: number): Promise<ConversationResponse> {
    const response = await apiService.get<ConversationAPIResponse>(
      `conversations/${conversationId}`,
    );

    const { data: conversation } = response;
    return {
      conversation: transformConversation(conversation),
    };
  }

  static async fetchPreviousMessages(payload: MessagesPayload): Promise<MessagesResponse> {
    const { conversationId, beforeId, afterId } = payload;

    const params: Record<string, number> = {};
    if (beforeId) {
      params.before = beforeId;
    }
    if (afterId) {
      params.after = afterId;
    }

    const response = await apiService.get<MessagesAPIResponse>(
      `conversations/${conversationId}/messages`,
      {
        params,
      },
    );
    const { meta, payload: messages } = response.data;
    return {
      meta: transformConversationMeta(meta),
      messages: messages.map(transformMessage),
      conversationId,
    };
  }

  static async sendMessage(
    conversationId: number,
    payload: MessageBuilderPayload,
    config: AxiosRequestConfig,
  ): Promise<SendMessageAPIResponse> {
    const response = await apiService.post<SendMessageAPIResponse>(
      `conversations/${conversationId}/messages`,
      payload,
      config,
    );
    return response.data;
  }

  static async retryMessage({
    conversationId,
    messageId,
  }: RetryMessagePayload): Promise<SendMessageAPIResponse> {
    const response = await apiService.post<SendMessageAPIResponse>(
      `conversations/${conversationId}/messages/${messageId}/retry`,
    );
    return response.data;
  }

  static async markMessagesUnread(
    payload: MarkMessagesUnreadPayload,
  ): Promise<MarkMessageReadOrUnreadResponse> {
    const { conversationId } = payload;
    const response = await apiService.post<MarkMessagesUnreadAPIResponse>(
      `conversations/${conversationId}/unread`,
    );
    const { id, unread_count: unreadCount, agent_last_seen_at: agentLastSeenAt } = response.data;
    return {
      conversationId: id,
      unreadCount,
      agentLastSeenAt,
    };
  }

  static async markMessageRead(
    payload: MarkMessageReadPayload,
  ): Promise<MarkMessageReadOrUnreadResponse> {
    const { conversationId } = payload;
    const response = await apiService.post<MarkMessageReadAPIResponse>(
      `conversations/${conversationId}/update_last_seen`,
    );
    const { id, unread_count: unreadCount, agent_last_seen_at: agentLastSeenAt } = response.data;
    return {
      conversationId: id,
      unreadCount,
      agentLastSeenAt,
    };
  }

  static async deleteMessage(payload: DeleteMessagePayload): Promise<DeleteMessageAPIResponse> {
    const { conversationId, messageId } = payload;
    const response = await apiService.delete<DeleteMessageAPIResponse>(
      `conversations/${conversationId}/messages/${messageId}`,
    );
    return response.data;
  }

  static async toggleTyping(payload: TypingPayload): Promise<void> {
    const { conversationId, typingStatus, isPrivate } = payload;
    await apiService.post(`conversations/${conversationId}/toggle_typing_status`, {
      typing_status: typingStatus,
      is_private: isPrivate,
    });
  }

  static async translateMessage(
    payload: TranslateMessagePayload,
  ): Promise<TranslateMessageAPIResponse> {
    const { conversationId, messageId, targetLanguage } = payload;
    const response = await apiService.post<TranslateMessageAPIResponse>(
      `conversations/${conversationId}/messages/${messageId}/translate`,
      { target_language: targetLanguage },
    );
    return response.data;
  }

  static async forwardMessage(payload: ForwardMessagePayload): Promise<ForwardMessageAPIResponse> {
    const { conversationId, messageId, destinationConversationIds, includeAttachments, asPrivate } =
      payload;
    const response = await apiService.post<ForwardMessageAPIResponse>(
      `conversations/${conversationId}/messages/${messageId}/forward`,
      {
        destination_conversation_ids: destinationConversationIds,
        include_attachments: includeAttachments,
        as_private: asPrivate,
      },
    );
    return {
      forwarded: (response.data.forwarded || []).map(transformMessage),
      failed: response.data.failed || [],
    };
  }
}
