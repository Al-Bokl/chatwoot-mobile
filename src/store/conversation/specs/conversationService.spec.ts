import { ConversationService } from '../conversationService';
import { apiService } from '@/services/APIService';
import { conversation, conversationListResponse } from './conversationMockData';
import {
  transformConversation,
  transformConversationListMeta,
  transformMessage,
} from '@/utils/camelCaseKeys';
import type { Message } from '@/types';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('ConversationService', () => {
  it('should fetch all conversations', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({
      data: conversationListResponse,
    });

    const result = await ConversationService.getConversations({
      status: 'open',
      assigneeType: 'all',
      page: 1,
      sortBy: 'latest',
    });
    expect(apiService.get).toHaveBeenCalledWith('conversations', {
      params: {
        inbox_id: null,
        assignee_type: 'all',
        status: 'open',
        page: 1,
        sort_by: 'latest',
      },
    });
    expect(result).toEqual({
      conversations: conversationListResponse.data.payload.map(transformConversation),
      meta: transformConversationListMeta(conversationListResponse.data.meta),
    });
  });

  it('requests server-side unread filtering only when the unread flag is set', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({
      data: conversationListResponse,
    });

    await ConversationService.getConversations({
      status: 'open',
      assigneeType: 'all',
      page: 2,
      sortBy: 'latest',
      unread: true,
    });

    expect(apiService.get).toHaveBeenCalledWith('conversations', {
      params: {
        inbox_id: null,
        assignee_type: 'all',
        status: 'open',
        page: 2,
        sort_by: 'latest',
        unread: true,
      },
    });
  });

  it('should fetch conversation', async () => {
    (apiService.get as jest.Mock).mockResolvedValueOnce({
      data: conversation,
    });

    const result = await ConversationService.fetchConversation(1);
    expect(result).toEqual({
      conversation: transformConversation(conversation),
    });

    expect(apiService.get).toHaveBeenCalledWith('conversations/1');
  });

  it('should toggle conversation status', async () => {
    (apiService.post as jest.Mock).mockResolvedValueOnce({
      data: {
        payload: {
          conversation_id: 1,
          current_status: 'resolved',
          snoozed_until: null,
        },
      },
    });

    const result = await ConversationService.toggleConversationStatus({
      conversationId: 1,
      payload: { status: 'resolved', snoozed_until: null },
    });
    expect(apiService.post).toHaveBeenCalledWith('conversations/1/toggle_status', {
      status: 'resolved',
      snoozed_until: null,
    });

    expect(result).toEqual({
      conversationId: 1,
      currentStatus: 'resolved',
      snoozedUntil: null,
    });
  });

  it('should mute conversation', async () => {
    await ConversationService.muteConversation({ conversationId: 1 });

    expect(apiService.post).toHaveBeenCalledWith('conversations/1/mute');
  });

  it('should retry a message', async () => {
    (apiService.post as jest.Mock).mockResolvedValueOnce({ data: { id: 12 } });

    const result = await ConversationService.retryMessage({ conversationId: 1, messageId: 12 });

    expect(apiService.post).toHaveBeenCalledWith('conversations/1/messages/12/retry');
    expect(result).toEqual({ id: 12 });
  });

  it('should forward a message to destination conversations', async () => {
    const forwardedMessage = {
      id: 99,
      content: 'urgne غرفة عمليات',
      conversation_id: 5,
      message_type: 1,
      content_attributes: {
        forwarded_from: {
          message_id: 7,
          conversation_id: 1,
          conversation_display_id: 12288,
          inbox_name: '003 - WhatsApp',
          sender_name: 'احمد فؤاد',
        },
      },
      created_at: 1690000000,
    };
    (apiService.post as jest.Mock).mockResolvedValueOnce({
      data: {
        forwarded: [forwardedMessage],
        failed: [{ conversation_id: 6, error: 'Conversation cannot be replied to' }],
      },
    });

    const result = await ConversationService.forwardMessage({
      conversationId: 1,
      messageId: 7,
      destinationConversationIds: [5, 6],
      includeAttachments: true,
      asPrivate: false,
    });

    expect(apiService.post).toHaveBeenCalledWith('conversations/1/messages/7/forward', {
      destination_conversation_ids: [5, 6],
      include_attachments: true,
      as_private: false,
    });
    expect(result.forwarded).toEqual([transformMessage(forwardedMessage)]);
    expect(result.failed).toEqual([
      { conversation_id: 6, error: 'Conversation cannot be replied to' },
    ]);
    expect((result.forwarded[0] as Message).contentAttributes?.forwardedFrom?.inboxName).toBe(
      '003 - WhatsApp',
    );
  });
});
