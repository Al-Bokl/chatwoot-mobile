import {
  buildConversationListPayload,
  getLastMessage,
  getStatusFilterOptions,
  hasAnyUnreadConversation,
  shouldApplyFilters,
} from '@/utils/conversationUtils';
import { defaultFilterState } from '@/store/conversation/conversationFilterSlice';
import { ContentType, Conversation, MessageStatus } from '@/types';

export const conversation: Conversation = {
  id: 250,
  accountId: 1,
  additionalAttributes: {},
  agentLastSeenAt: 1,
  assigneeLastSeenAt: 1,
  canReply: true,
  contactLastSeenAt: 1,
  createdAt: 1,
  customAttributes: {},
  firstReplyCreatedAt: 1,
  inboxId: 1,
  labels: [],
  lastActivityAt: 1,
  muted: false,
  priority: 'low',
  snoozedUntil: null,
  status: 'open',
  unreadCount: 1,
  uuid: '123',
  waitingSince: 1,
  lastNonActivityMessage: null,
  meta: {
    sender: {
      id: 1,
      name: 'Test Sender',
      thumbnail: '',
      email: '',
      phoneNumber: null,
      additionalAttributes: {},
      customAttributes: {},
      createdAt: 1,
      identifier: null,
      lastActivityAt: 1,
      type: 'contact',
    },
    assignee: {
      id: 1,
      name: 'Test Assignee',
      thumbnail: '',
      email: '',
      customAttributes: {},
    },
    team: null,
    hmacVerified: false,
    channel: 'Channel::Whatsapp',
  },
  timestamp: 1,
  slaPolicyId: null,
  appliedSla: null,
  slaEvents: [],
  messages: [
    {
      id: 438072,
      content:
        'Chatwoot enables your team to be more productive, faster, and collaborate without switching apps.',
      inboxId: 37,
      conversationId: 5811,
      messageType: 1,
      createdAt: 1620980262,
      private: false,
      status: 'sent',
      sourceId: null,
      senderId: 1,
      attachments: [],
      contentAttributes: null,
      contentType: 'text',
      echoId: null,
      sender: null,
      lastNonActivityMessage: null,
      conversation: null,
      shouldRenderAvatar: false,
    },
    {
      id: 438100,
      content: 'Hey, how are you?',
      inboxId: 37,
      conversationId: 5812,
      messageType: 0,
      createdAt: 1621145476,
      private: false,
      status: 'sent',
      sourceId: null,
      senderId: 1,
      attachments: [],
      contentAttributes: null,
      contentType: 'text',
      echoId: null,
      sender: null,
      lastNonActivityMessage: null,
      conversation: null,
      shouldRenderAvatar: false,
    },
  ],
};

const lastMessage = {
  id: 438100,
  content: 'Hey, how are you?',
  inboxId: 37,
  conversationId: 5812,
  messageType: 0,
  createdAt: 1621145476,
  private: false,
  status: 'sent' as MessageStatus,
  sourceId: null,
  senderId: 1,
  attachments: [],
  contentAttributes: null,
  contentType: 'text' as ContentType,
  echoId: null,
  sender: null,
  lastNonActivityMessage: null,
  conversation: null,
  shouldRenderAvatar: false,
};

describe('getLastMessage', () => {
  it("should return last activity message if both api and store doesn't have other messages", () => {
    expect(getLastMessage(conversation)).toEqual(lastMessage);
  });
  it('should return message from store if store has latest message', () => {
    const testConversation = {
      ...conversation,
      messages: [],
      lastNonActivityMessage: lastMessage,
    };
    expect(getLastMessage(testConversation)).toEqual(lastMessage);
  });

  it('should return last non activity message from store if api value is empty', () => {
    const testConversation = {
      ...conversation,
      messages: [lastMessage],
    };
    expect(getLastMessage(testConversation)).toEqual(lastMessage);
  });

  it("should return last non activity message from store if store doesn't have any messages", () => {
    const testConversation = {
      ...conversation,
      messages: [lastMessage],
    };
    expect(getLastMessage(testConversation)).toEqual(lastMessage);
  });

  it('should return the api message when the conversation has no messages array', () => {
    const testConversation = {
      ...conversation,
      messages: undefined,
      lastNonActivityMessage: lastMessage,
    } as unknown as Conversation;
    expect(getLastMessage(testConversation)).toEqual(lastMessage);
  });

  it('should return null when the conversation has neither messages nor an api message', () => {
    const testConversation = {
      ...conversation,
      messages: undefined,
      lastNonActivityMessage: null,
    } as unknown as Conversation;
    expect(getLastMessage(testConversation)).toBeNull();
  });
});

describe('shouldApplyFilters', () => {
  const filtersWith = (status: string, inboxId = '0') => ({
    ...defaultFilterState,
    status,
    inbox_id: inboxId,
  });

  it('matches the unread view only for open conversations with unread messages', () => {
    expect(
      shouldApplyFilters(
        { ...conversation, status: 'open', unreadCount: 2 },
        filtersWith('unread'),
      ),
    ).toBe(true);
    expect(
      shouldApplyFilters(
        { ...conversation, status: 'open', unreadCount: 0 },
        filtersWith('unread'),
      ),
    ).toBe(false);
    expect(
      shouldApplyFilters(
        { ...conversation, status: 'resolved', unreadCount: 2 },
        filtersWith('unread'),
      ),
    ).toBe(false);
  });

  it('keeps the regular status matching untouched', () => {
    expect(shouldApplyFilters({ ...conversation, status: 'open' }, filtersWith('open'))).toBe(true);
    expect(shouldApplyFilters({ ...conversation, status: 'resolved' }, filtersWith('open'))).toBe(
      false,
    );
    expect(shouldApplyFilters({ ...conversation, status: 'resolved' }, filtersWith('all'))).toBe(
      true,
    );
  });

  it('still applies the inbox filter for the unread view', () => {
    expect(
      shouldApplyFilters(
        { ...conversation, status: 'open', unreadCount: 1, inboxId: 1 },
        filtersWith('unread', '1'),
      ),
    ).toBe(true);
    expect(
      shouldApplyFilters(
        { ...conversation, status: 'open', unreadCount: 1, inboxId: 2 },
        filtersWith('unread', '1'),
      ),
    ).toBe(false);
  });
});

describe('buildConversationListPayload', () => {
  it('maps the unread filter to status open plus unread=true', () => {
    const payload = buildConversationListPayload({ ...defaultFilterState, status: 'unread' }, 2);

    expect(payload).toEqual({
      status: 'open',
      assigneeType: 'all',
      page: 2,
      sortBy: 'latest',
      inboxId: 0,
      unread: true,
    });
  });

  it('omits unread for the regular views', () => {
    const payload = buildConversationListPayload({ ...defaultFilterState, status: 'open' }, 1);

    expect(payload.status).toBe('open');
    expect(payload.unread).toBeUndefined();
    expect(payload).toEqual({
      status: 'open',
      assigneeType: 'all',
      page: 1,
      sortBy: 'latest',
      inboxId: 0,
    });
  });
});

describe('getStatusFilterOptions', () => {
  it('limits regular users to All and Unread', () => {
    expect(getStatusFilterOptions(false)).toEqual(['all', 'unread']);
  });

  it('keeps the complete status list for Super Admins', () => {
    expect(getStatusFilterOptions(true)).toEqual([
      'all',
      'unread',
      'open',
      'pending',
      'snoozed',
      'resolved',
    ]);
  });
});

describe('hasAnyUnreadConversation', () => {
  const withUnreadCount = (unreadCount: number) =>
    ({ ...conversation, id: conversation.id + unreadCount, unreadCount }) as Conversation;

  it('targets mark-as-read when any selected conversation is unread', () => {
    expect(hasAnyUnreadConversation([withUnreadCount(0), withUnreadCount(2)])).toBe(true);
  });

  it('targets mark-as-unread when every selected conversation is read', () => {
    expect(hasAnyUnreadConversation([withUnreadCount(0), withUnreadCount(0)])).toBe(false);
  });

  it('treats a missing unreadCount as read', () => {
    expect(
      hasAnyUnreadConversation([{ id: 9, unreadCount: undefined } as unknown as Conversation]),
    ).toBe(false);
  });

  it('returns false for an empty selection', () => {
    expect(hasAnyUnreadConversation([])).toBe(false);
  });
});
