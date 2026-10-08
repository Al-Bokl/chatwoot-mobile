import React from 'react';
import renderer, { act } from 'react-test-renderer';
import ChatScreen from '../ChatScreen';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { NotificationService } from '@/store/notification/notificationService';

jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: {
      View,
      Text,
      createAnimatedComponent: (c: unknown) => c,
    },
    useSharedValue: jest.fn(() => ({ value: 0 })),
    useAnimatedStyle: jest.fn(() => ({})),
    withSpring: jest.fn((val: unknown) => val),
    withTiming: jest.fn((val: unknown) => val),
  };
});

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    dispatch: jest.fn(),
    canGoBack: () => true,
  }),
  StackActions: {
    pop: jest.fn(),
    replace: jest.fn(),
  },
}));

jest.mock('@/hooks', () => ({
  useAppDispatch: jest.fn(),
  useAppSelector: jest.fn(),
}));

jest.mock('@/store/notification/notificationService', () => ({
  NotificationService: {
    markAsRead: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@/components-next', () => ({
  Button: () => null,
}));

jest.mock('@/components-next/common', () => ({
  ScreenStatusBar: () => null,
}));

jest.mock('../components', () => ({
  ChatHeaderContainer: () => null,
  MessagesListContainer: () => null,
  ReplyBoxContainer: () => null,
}));

jest.mock('../components/whatsapp-templates', () => ({
  WhatsAppTemplatesList: () => null,
}));

jest.mock('@/context', () => ({
  ChatWindowProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useChatWindowContext: () => ({
    conversationId: 42,
  }),
}));

describe('ChatScreen read/unread behavior regression tests', () => {
  const mockDispatch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useAppDispatch as unknown as jest.Mock).mockReturnValue(mockDispatch);
  });

  it('opening an unread conversation does NOT mark it as read or clear its unread count', () => {
    const unreadConversation = {
      id: 42,
      unreadCount: 5,
      status: 'open',
      inboxId: 1,
      meta: { sender: { name: 'Customer', thumbnail: '' } },
      messages: [],
    };

    (useAppSelector as unknown as jest.Mock).mockImplementation(selector => {
      const state = {
        conversations: {
          entities: { 42: unreadConversation },
          isConversationFetching: false,
          error: null,
        },
        auth: {
          user: {
            account_id: 1,
          },
        },
      };
      if (typeof selector === 'function') {
        return selector(state);
      }
      return undefined;
    });

    const route = {
      key: 'ChatScreen-key',
      name: 'ChatScreen' as const,
      params: {
        conversationId: 42,
        isConversationOpenedExternally: false,
      },
    };

    let testRenderer: renderer.ReactTestRenderer;
    act(() => {
      testRenderer = renderer.create(
        <ChatScreen route={route as never} navigation={{} as never} />,
      );
    });

    // Verify mockDispatch was NOT called with any action that clears unread or marks read
    const dispatchedActions = mockDispatch.mock.calls.map(([action]) =>
      typeof action === 'function' ? action.name : action?.type || action,
    );

    // No clearLocalUnreadCount or markMessageRead or unread modifications
    expect(dispatchedActions).not.toContain('conversation/clearLocalUnreadCount');
    expect(dispatchedActions).not.toContain('conversations/markMessageRead');
    expect(dispatchedActions).not.toContain('conversations/markMessageRead/pending');
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: expect.stringMatching(/read/i) }),
    );

    // Unread count of the conversation entity remains untouched
    expect(unreadConversation.unreadCount).toBe(5);

    // NotificationService.markAsRead must not be called when opening normally
    expect(NotificationService.markAsRead).not.toHaveBeenCalled();

    // Re-rendering (simulating staying on screen, viewing, scrolling) does not trigger any read action
    act(() => {
      testRenderer.update(<ChatScreen route={route as never} navigation={{} as never} />);
    });

    expect(unreadConversation.unreadCount).toBe(5);
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: expect.stringMatching(/read/i) }),
    );
  });

  it('marks only the push notification read when opened via push notification with actor params', () => {
    const unreadConversation = {
      id: 42,
      unreadCount: 3,
      status: 'open',
      inboxId: 1,
      meta: { sender: { name: 'Customer', thumbnail: '' } },
      messages: [],
    };

    (useAppSelector as unknown as jest.Mock).mockImplementation(selector => {
      const state = {
        conversations: {
          entities: { 42: unreadConversation },
          isConversationFetching: false,
          error: null,
        },
        auth: {
          user: {
            account_id: 1,
          },
        },
      };
      if (typeof selector === 'function') {
        return selector(state);
      }
      return undefined;
    });

    const route = {
      key: 'ChatScreen-key',
      name: 'ChatScreen' as const,
      params: {
        conversationId: 42,
        primaryActorId: 101,
        primaryActorType: 'Conversation',
        isConversationOpenedExternally: true,
      },
    };

    act(() => {
      renderer.create(<ChatScreen route={route as never} navigation={{} as never} />);
    });

    // The notification service was called for the deep-linked notification
    expect(NotificationService.markAsRead).toHaveBeenCalledWith({
      primaryActorId: 101,
      primaryActorType: 'Conversation',
    });

    // But the conversation itself was NOT marked as read or cleared locally
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: expect.stringMatching(/read/i) }),
    );
    expect(unreadConversation.unreadCount).toBe(3);
  });
});
