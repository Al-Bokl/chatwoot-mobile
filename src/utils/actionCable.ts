import {
  updateConversation,
  updateConversationLastActivity,
  addConversation,
  addOrUpdateMessage,
} from '@/store/conversation/conversationSlice';
import {
  addContact,
  updateContact,
  removeContact,
  updateContactsPresence,
} from '@/store/contact/contactSlice';
import { setTypingUsers, removeTypingUser } from '@/store/conversation/conversationTypingSlice';
import BaseActionCableConnector from './baseActionCableConnector';
import { store } from '@/store';
import { Contact, Conversation, Message, PresenceUpdateData, TypingData } from '@/types';
import {
  transformMessage,
  transformConversation,
  transformTypingData,
  transformContact,
  toUnixTimestamp,
} from './camelCaseKeys';
import { logout, setCurrentUserAvailability } from '@/store/auth/authSlice';
import { showToast } from '@/utils/toastUtils';
import I18n from '@/i18n';

interface ActionCableConfig {
  pubSubToken: string;
  webSocketUrl: string;
  accountId: number;
  userId: number;
}

class ActionCableConnector extends BaseActionCableConnector {
  private CancelTyping: { [key: number]: NodeJS.Timeout | null };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected events: { [key: string]: (data: any) => void };

  constructor(pubSubToken: string, webSocketUrl: string, accountId: number, userId: number) {
    super(pubSubToken, webSocketUrl, accountId, userId);
    this.CancelTyping = {};
    this.events = {
      'message.created': this.onMessageCreated,
      'message.updated': this.onMessageUpdated,
      'conversation.created': this.onConversationCreated,
      'conversation.status_changed': this.onStatusChange,
      'conversation.read': this.onConversationRead,
      'assignee.changed': this.onAssigneeChanged,
      'conversation.updated': this.onConversationUpdated,
      'conversation.typing_on': this.onTypingOn,
      'conversation.typing_off': this.onTypingOff,
      'contact.updated': this.onContactUpdate,
      'contact.deleted': this.onContactDelete,
      'presence.update': this.onPresenceUpdate,
      'user:logout': this.onForcedLogout,

      // TODO: Handle all these events later
      // 'conversation.contact_changed': this.onConversationContactChange,
      // 'conversation.mentioned': this.onConversationMentioned,
      // 'first.reply.created': this.onFirstReplyCreated,
    };
  }

  onMessageCreated = (data: Message) => {
    const message = transformMessage(data);
    const { conversation, conversationId } = message;
    // The nested conversation payload carries last_activity_at, but it can be
    // absent (older backend events) or an ISO string; the message's own created_at
    // is that message's activity time, so it is the fallback — either way the
    // conversation repositions immediately instead of waiting for a refetch.
    const lastActivityAt =
      toUnixTimestamp(conversation?.lastActivityAt) ?? toUnixTimestamp(message.createdAt);
    if (lastActivityAt != null && conversationId != null) {
      store.dispatch(updateConversationLastActivity({ lastActivityAt, conversationId }));
    }
    store.dispatch(addOrUpdateMessage(message));
  };

  onConversationCreated = (data: Conversation) => {
    const conversation = transformConversation(data);
    store.dispatch(addConversation(conversation));
    // The contact — not the conversation — is the entity the contacts adapter
    // stores; dispatching the conversation itself polluted the adapter with a
    // bogus entity keyed by the conversation id.
    if (conversation.meta?.sender) {
      store.dispatch(addContact(conversation.meta.sender));
    }
  };

  onMessageUpdated = (data: Message) => {
    const message = transformMessage(data);
    const { conversation, conversationId } = message;
    // An edit does not usually change activity, but the server may bump
    // last_activity_at on some updates (e.g. an attachment finishing upload). The
    // nested conversation carries it when it does; forwarding it here keeps the
    // edit path from moving the row's displayed time without moving the sort key.
    const lastActivityAt =
      toUnixTimestamp(conversation?.lastActivityAt) ?? toUnixTimestamp(message.createdAt);
    if (lastActivityAt != null && conversationId != null) {
      store.dispatch(updateConversationLastActivity({ lastActivityAt, conversationId }));
    }
    store.dispatch(addOrUpdateMessage(message));
  };

  onConversationUpdated = (data: Conversation) => {
    const conversation = transformConversation(data);
    store.dispatch(updateConversation(conversation));
    if (conversation.meta?.sender) {
      store.dispatch(addContact(conversation.meta.sender));
    }
  };

  onContactDelete = (data: Contact) => {
    const contact = transformContact(data);
    if (contact?.id != null) {
      // Rows fall back to meta.sender data when the contact entity is gone.
      store.dispatch(removeContact(contact.id));
    }
  };

  onAssigneeChanged = (data: Conversation) => {
    const conversation = transformConversation(data);
    store.dispatch(updateConversation(conversation));
  };

  onStatusChange = (data: Conversation) => {
    const conversation = transformConversation(data);
    store.dispatch(updateConversation(conversation));
  };

  onConversationRead = (data: Conversation) => {
    const conversation = transformConversation(data);
    store.dispatch(updateConversation(conversation));
  };

  onContactUpdate = (data: Contact) => {
    const contact = transformContact(data);
    store.dispatch(updateContact(contact));
  };

  onTypingOn = (data: TypingData) => {
    const typingData = transformTypingData(data);
    const { conversation, user } = typingData;
    const conversationId = conversation.id;
    store.dispatch(setTypingUsers({ conversationId, user }));
    this.initTimer(typingData);
  };

  onTypingOff = (data: TypingData) => {
    const typingData = transformTypingData(data);
    const { conversation, user } = typingData;
    const conversationId = conversation.id;
    store.dispatch(removeTypingUser({ conversationId, user }));
    this.clearTimer(conversationId);
  };

  private initTimer = (data: TypingData) => {
    const { conversation } = data;
    const conversationId = conversation.id;
    if (this.CancelTyping[conversationId]) {
      clearTimeout(this.CancelTyping[conversationId]!);
      this.CancelTyping[conversationId] = null;
    }
    this.CancelTyping[conversationId] = setTimeout(() => {
      this.onTypingOff(data);
    }, 30000);
  };

  private clearTimer = (conversationId: number) => {
    if (this.CancelTyping[conversationId]) {
      clearTimeout(this.CancelTyping[conversationId]!);
      this.CancelTyping[conversationId] = null;
    }
  };

  // Removes every pending typing auto-stop timer. Called on teardown so a stale
  // timer can't dispatch onTypingOff into the reset (logged-out) store.
  clearTypingTimers = () => {
    Object.keys(this.CancelTyping).forEach(conversationId => {
      this.clearTimer(Number(conversationId));
    });
    this.CancelTyping = {};
  };

  // The server invalidated this session (e.g. it was revoked elsewhere). The
  // web client logs out on the same event (actionCable.js onLogout); routing
  // through auth/logout lets the logout middleware run the full teardown.
  onForcedLogout = () => {
    showToast({ message: I18n.t('ERRORS.SESSION_EXPIRED') });
    store.dispatch(logout());
  };

  onPresenceUpdate = (data: PresenceUpdateData) => {
    const { contacts, users } = data;
    store.dispatch(
      updateContactsPresence({
        contacts,
      }),
    );
    store.dispatch(
      setCurrentUserAvailability({
        users,
      }),
    );
  };
}

let currentConnector: ActionCableConnector | null = null;

export default {
  init({ pubSubToken, webSocketUrl, accountId, userId }: ActionCableConfig) {
    currentConnector?.disconnect();
    currentConnector = new ActionCableConnector(pubSubToken, webSocketUrl, accountId, userId);
    return currentConnector;
  },
  // Called on logout (pubSubToken cleared): kills the socket, the presence
  // heartbeat and the typing timers so a logged-out session stops receiving
  // server events and can't fire stale typing dispatches.
  disconnect() {
    currentConnector?.clearTypingTimers();
    currentConnector?.disconnect();
    currentConnector = null;
  },
  pausePresence() {
    currentConnector?.pausePresence();
  },
  resumePresence() {
    currentConnector?.resumePresence();
  },
};
