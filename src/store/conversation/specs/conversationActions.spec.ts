import { conversationActions } from '../conversationActions';
import { ConversationService } from '../conversationService';
import { MESSAGE_STATUS } from '@/constants';
import type { Message } from '@/types';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('../conversationService', () => ({
  ConversationService: {
    retryMessage: jest.fn(),
    sendMessage: jest.fn(),
    forwardMessage: jest.fn(),
    markMessageRead: jest.fn(),
    markMessagesUnread: jest.fn(),
  },
}));

const runThunk = async (message: Message, unreadCount?: number) => {
  const dispatch = jest.fn();
  const thunk = conversationActions.retryMessage(message);
  // The thunk reads the conversation pool for the read-on-reply gate; an
  // unreadCount > 0 means the reply should also persist read state.
  await thunk(
    dispatch,
    () => ({
      conversations: {
        ids: unreadCount === undefined ? [] : [message.conversationId],
        entities: unreadCount === undefined ? {} : { [message.conversationId]: { unreadCount } },
      },
    }),
    undefined,
  );
  return dispatch;
};

const addOrUpdateMessagePayloads = (dispatch: jest.Mock) =>
  dispatch.mock.calls
    .map(([action]) => action)
    .filter(action => action?.type === 'conversation/addOrUpdateMessage')
    .map(action => action.payload);

const failedMessage = (overrides: Partial<Message> = {}): Message =>
  ({
    id: 12,
    conversationId: 1,
    content: 'Hello',
    attachments: [],
    private: false,
    echoId: 'abcd1234',
    message: 'Hello',
    status: MESSAGE_STATUS.FAILED,
    contentAttributes: null,
    ...overrides,
  }) as unknown as Message;

describe('conversationActions.retryMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the retry endpoint when the message failed with an external error', async () => {
    // The retry endpoint renders the same message partial as create, so the response carries the
    // id and conversation_id needed to move the message out of the progress state
    (ConversationService.retryMessage as jest.Mock).mockResolvedValueOnce({
      id: 12,
      conversation_id: 1,
      content: 'Hello',
      content_attributes: {},
    });

    const message = failedMessage({
      contentAttributes: { externalError: 'Recipient unreachable' },
    } as Partial<Message>);
    const dispatch = await runThunk(message);

    expect(ConversationService.retryMessage).toHaveBeenCalledWith({
      conversationId: 1,
      messageId: 12,
    });
    expect(ConversationService.sendMessage).not.toHaveBeenCalled();

    const payloads = addOrUpdateMessagePayloads(dispatch);
    expect(payloads[0].status).toBe(MESSAGE_STATUS.PROGRESS);
    // Without a conversationId and id the reducer cannot place the message and the bubble would be
    // left stuck showing as sending
    expect(payloads[1]).toEqual(
      expect.objectContaining({
        id: 12,
        conversationId: 1,
        status: MESSAGE_STATUS.SENT,
      }),
    );
  });

  it('creates the message again when it never reached the server', async () => {
    (ConversationService.sendMessage as jest.Mock).mockResolvedValueOnce({
      id: 13,
      conversation_id: 1,
      content: 'Hello',
      echo_id: 'abcd1234',
    });

    const dispatch = await runThunk(failedMessage());

    expect(ConversationService.retryMessage).not.toHaveBeenCalled();
    expect(ConversationService.sendMessage).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ content: 'Hello', echo_id: 'abcd1234' }),
      { headers: { 'Content-Type': 'application/json' } },
    );

    const payloads = addOrUpdateMessagePayloads(dispatch);
    expect(payloads[0].status).toBe(MESSAGE_STATUS.PROGRESS);
    expect(payloads[1].status).toBe(MESSAGE_STATUS.SENT);
  });

  it('puts the message back into a failed state when the retry fails', async () => {
    (ConversationService.sendMessage as jest.Mock).mockRejectedValueOnce({
      response: { data: { errors: ['Network unreachable'] } },
    });

    const dispatch = await runThunk(failedMessage());

    const payloads = addOrUpdateMessagePayloads(dispatch);
    expect(payloads[0].status).toBe(MESSAGE_STATUS.PROGRESS);
    expect(payloads[1]).toEqual(
      expect.objectContaining({
        status: MESSAGE_STATUS.FAILED,
        meta: { error: 'Network unreachable' },
      }),
    );
  });

  describe('read-on-reply gate (mirrors the web: public reply + was unread)', () => {
    const runGateCase = async (overrides: Partial<Message>, unreadCount?: number) => {
      (ConversationService.sendMessage as jest.Mock).mockResolvedValueOnce({
        id: 13,
        conversation_id: 1,
        content: 'Hello',
        echo_id: 'abcd1234',
      });
      const markReadSpy = jest.spyOn(conversationActions, 'markMessageRead');
      await runThunk(failedMessage(overrides), unreadCount);
      return markReadSpy;
    };

    it('persists read state when a public reply is sent to an unread conversation', async () => {
      const markReadSpy = await runGateCase({}, 3);
      expect(markReadSpy).toHaveBeenCalledTimes(1);
      expect(markReadSpy).toHaveBeenCalledWith({ conversationId: 1 });
    });

    it('does not persist read state when the conversation was already read', async () => {
      const markReadSpy = await runGateCase({}, 0);
      expect(markReadSpy).not.toHaveBeenCalled();
    });

    it('never persists read state for private notes, even on unread conversations', async () => {
      const markReadSpy = await runGateCase({ private: true }, 5);
      expect(markReadSpy).not.toHaveBeenCalled();
    });
  });
});

describe('conversationActions.forwardMessage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const runForwardThunk = async () => {
    const dispatch = jest.fn();
    const thunk = conversationActions.forwardMessage({
      conversationId: 1,
      messageId: 7,
      destinationConversationIds: [5, 6],
      includeAttachments: true,
      asPrivate: false,
    });
    await thunk(dispatch, () => ({ conversations: { ids: [], entities: {} } }), undefined);
    return dispatch;
  };

  it('upserts each forwarded message into its destination conversation', async () => {
    (ConversationService.forwardMessage as jest.Mock).mockResolvedValueOnce({
      forwarded: [
        { id: 91, content: 'Hello', conversationId: 5, contentAttributes: {} },
        { id: 92, content: 'Hello', conversationId: 6, contentAttributes: {} },
      ],
      failed: [],
    });

    const dispatch = await runForwardThunk();

    expect(ConversationService.forwardMessage).toHaveBeenCalledWith({
      conversationId: 1,
      messageId: 7,
      destinationConversationIds: [5, 6],
      includeAttachments: true,
      asPrivate: false,
    });
    // This upsert is what makes forwarded messages show up when a destination conversation is
    // already open, matching how messages arriving over ActionCable are inserted.
    const payloads = addOrUpdateMessagePayloads(dispatch);
    expect(payloads).toHaveLength(2);
    expect(payloads.map(payload => payload.id)).toEqual([91, 92]);
    expect(payloads.map(payload => payload.conversationId)).toEqual([5, 6]);
  });

  it('keeps per-destination failures without dispatching anything for them', async () => {
    (ConversationService.forwardMessage as jest.Mock).mockResolvedValueOnce({
      forwarded: [{ id: 91, content: 'Hello', conversationId: 5, contentAttributes: {} }],
      failed: [{ conversation_id: 6, error: 'Conversation cannot be replied to' }],
    });

    const dispatch = await runForwardThunk();

    const payloads = addOrUpdateMessagePayloads(dispatch);
    expect(payloads).toHaveLength(1);
    expect(payloads[0].conversationId).toBe(5);
  });
});

describe('conversationActions.sendMessage read-on-reply behavior', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const runSendThunk = async (
    payload: { conversationId: number; message: string; private?: boolean },
    unreadCount?: number,
  ) => {
    const dispatch = jest.fn();
    (ConversationService.sendMessage as jest.Mock).mockResolvedValueOnce({
      id: 99,
      conversation_id: payload.conversationId,
      content: payload.message,
      echo_id: 'echo-123',
    });
    const markReadSpy = jest.spyOn(conversationActions, 'markMessageRead');
    const thunk = conversationActions.sendMessage(payload as never);
    await thunk(
      dispatch,
      () => ({
        conversations: {
          ids: unreadCount === undefined ? [] : [payload.conversationId],
          entities: unreadCount === undefined ? {} : { [payload.conversationId]: { unreadCount } },
        },
      }),
      undefined,
    );
    return { dispatch, markReadSpy };
  };

  it('marks conversation as read when sending a public reply to an unread conversation', async () => {
    const { markReadSpy } = await runSendThunk(
      { conversationId: 1, message: 'Hello customer', private: false },
      2,
    );
    expect(markReadSpy).toHaveBeenCalledTimes(1);
    expect(markReadSpy).toHaveBeenCalledWith({ conversationId: 1 });
  });

  it('does NOT mark conversation as read when sending a public reply to an already read conversation', async () => {
    const { markReadSpy } = await runSendThunk(
      { conversationId: 1, message: 'Follow up', private: false },
      0,
    );
    expect(markReadSpy).not.toHaveBeenCalled();
  });

  it('does NOT mark conversation as read when sending a private note even if unread', async () => {
    const { markReadSpy } = await runSendThunk(
      { conversationId: 1, message: 'Internal note', private: true },
      4,
    );
    expect(markReadSpy).not.toHaveBeenCalled();
  });
});

describe('conversationActions explicit read/unread actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('markMessageRead calls ConversationService.markMessageRead with payload', async () => {
    (ConversationService.markMessageRead as jest.Mock).mockResolvedValueOnce({
      conversationId: 1,
      unreadCount: 0,
      agentLastSeenAt: 1234567,
    });
    const dispatch = jest.fn();
    const thunk = conversationActions.markMessageRead({ conversationId: 1 });
    const result = await thunk(dispatch, () => ({}), undefined);
    expect(ConversationService.markMessageRead).toHaveBeenCalledWith({ conversationId: 1 });
    expect(result.payload).toEqual({
      conversationId: 1,
      unreadCount: 0,
      agentLastSeenAt: 1234567,
    });
  });

  it('markMessagesUnread calls ConversationService.markMessagesUnread with payload', async () => {
    (ConversationService.markMessagesUnread as jest.Mock).mockResolvedValueOnce({
      conversationId: 1,
      unreadCount: 1,
      agentLastSeenAt: 1234567,
    });
    const dispatch = jest.fn();
    const thunk = conversationActions.markMessagesUnread({ conversationId: 1 });
    const result = await thunk(dispatch, () => ({}), undefined);
    expect(ConversationService.markMessagesUnread).toHaveBeenCalledWith({ conversationId: 1 });
    expect(result.payload).toEqual({
      conversationId: 1,
      unreadCount: 1,
      agentLastSeenAt: 1234567,
    });
  });
});
