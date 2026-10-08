import type { Conversation } from '@/types';
import type { Message } from '@/types';
import type { AllStatusTypes } from '@/types/common/ConversationStatus';
import { groupBy } from 'lodash';

import type { FilterState } from '@/store/conversation/conversationFilterSlice';
import type { ConversationPayload } from '@/store/conversation/conversationTypes';
import { PendingMessage } from '@/store/conversation/conversationTypes';
import { formatDate } from '@/utils/dateTimeUtils';
import { toUnixTimestamp } from '@/utils/camelCaseKeys';

/**
 * The list row renders `conversation.timestamp`, while the Latest sort orders by
 * `conversation.lastActivityAt`. Both are projections of the backend's single
 * `last_activity_at`, so they must always agree — a path that moves one without
 * the other makes a row display "now" while sorting among day-old rows, which is
 * exactly what "Latest is not descending" looks like.
 *
 * This resolves either projection to one finite activity time: the newer of the
 * two when both are usable, the surviving one when only one is present (legacy
 * persisted entities and partial payloads can carry either), and null when
 * neither is. Callers that mutate must write both fields back so the projections
 * cannot drift apart; the sort comparator reads through this so a malformed value
 * can never yield NaN, which Array#sort treats as "equal" and turns into a
 * partially unordered list.
 */
export const resolveConversationActivityAt = (
  conversation: Pick<Conversation, 'lastActivityAt' | 'timestamp'>,
): number | null => {
  const lastActivityAt = toUnixTimestamp(conversation.lastActivityAt);
  const timestamp = toUnixTimestamp(conversation.timestamp);
  if (lastActivityAt == null) {
    return timestamp;
  }
  if (timestamp == null) {
    return lastActivityAt;
  }
  return Math.max(lastActivityAt, timestamp);
};

// Regular users get a reduced status filter: the everything view plus the
// server-filtered unread view. Super Admins keep every status.
export const getStatusFilterOptions = (isSuperAdmin: boolean): AllStatusTypes[] =>
  isSuperAdmin ? ['all', 'unread', 'open', 'pending', 'snoozed', 'resolved'] : ['all', 'unread'];

// Bulk read-status toggle direction: one unseen incoming message in the selection
// targets "mark as read"; only an all-read selection flips it to "mark as unread".
export const hasAnyUnreadConversation = (conversations: Pick<Conversation, 'unreadCount'>[]) =>
  conversations.some(conversation => (conversation.unreadCount || 0) > 0);

const filterByStatus = (chatStatus: string, filterStatus: string) => {
  if (filterStatus === 'all') return true;
  // The unread view is server-filtered to open conversations (status=open +
  // unread=true), so its local counterpart matches on 'open'.
  if (filterStatus === 'unread') return chatStatus === 'open';
  return chatStatus === filterStatus;
};

export const shouldApplyFilters = (conversation: Conversation, filters: FilterState) => {
  const { inbox_id: inboxId, status } = filters;
  const { status: chatStatus, inboxId: chatInboxId } = conversation;
  let shouldFilter = filterByStatus(chatStatus, status);
  // Realtime reconciliation for the server-filtered unread view: a row leaves
  // when it is read (unreadCount 0) or resolved/reopened accordingly.
  if (status === 'unread') {
    shouldFilter = shouldFilter && (conversation.unreadCount || 0) > 0;
  }
  const hasInboxFilter = inboxId && inboxId !== '0';
  if (hasInboxFilter) {
    const filterByInbox = Number(inboxId) === chatInboxId;
    shouldFilter = shouldFilter && filterByInbox;
  }

  return shouldFilter;
};

export const buildConversationListPayload = (
  filters: FilterState,
  page: number,
  options?: { replaceExisting?: boolean },
): ConversationPayload => {
  // The unread filter is a view over open conversations: the API narrows via
  // unread=true while the status param keeps its regular value.
  const isUnreadFilter = filters.status === 'unread';
  return {
    status: isUnreadFilter ? 'open' : (filters.status as ConversationPayload['status']),
    assigneeType: filters.assignee_type as ConversationPayload['assigneeType'],
    page,
    sortBy: filters.sort_by as ConversationPayload['sortBy'],
    inboxId: parseInt(filters.inbox_id),
    unread: isUnreadFilter || undefined,
    replaceExisting: options?.replaceExisting,
  };
};

const getLastNonActivityMessage = (
  messageInStore: Message | null,
  messageFromAPI: Message | null,
): Message | null => {
  if (messageInStore && messageFromAPI) {
    return messageInStore.createdAt >= messageFromAPI.createdAt ? messageInStore : messageFromAPI;
  }
  return messageInStore || messageFromAPI;
};

export const getLastMessage = (conversation: Conversation): Message | null => {
  // transformConversation normalises this, so the fallback only covers
  // conversations built outside that path.
  const messages = conversation.messages ?? [];
  const lastMessageIncludingActivity = messages[messages.length - 1];
  // Walk backwards instead of filtering the whole array per row render; the last
  // non-activity message is what the preview needs in the common case.
  let lastNonActivityMessageInStore: Message | null = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].messageType !== 2) {
      lastNonActivityMessageInStore = messages[i];
      break;
    }
  }
  const lastNonActivityMessageFromAPI = conversation.lastNonActivityMessage;

  if (!lastNonActivityMessageInStore && !lastNonActivityMessageFromAPI) {
    return lastMessageIncludingActivity ?? null;
  }
  return getLastNonActivityMessage(lastNonActivityMessageInStore, lastNonActivityMessageFromAPI);
};

export const findPendingMessageIndex = (
  conversation: Conversation,
  message: PendingMessage | Message,
) => {
  const { echoId: tempMessageId } = message;
  return conversation.messages.findIndex(m => m.id === message.id || m.id === tempMessageId);
};

export type SectionGroupMessages = {
  data: Message[];
  date: string;
};

export const getGroupedMessages = (messages: Message[]): SectionGroupMessages[] => {
  const conversationGroupedByDate = groupBy(Object.values(messages), (message: Message) =>
    formatDate(message.createdAt),
  );
  return Object.keys(conversationGroupedByDate).map(date => {
    const groupedMessages = conversationGroupedByDate[date].map(
      (message: Message, index: number) => {
        let shouldRenderAvatar = false;
        if (index === conversationGroupedByDate[date].length - 1) {
          shouldRenderAvatar = true;
        } else {
          const nextMessage = conversationGroupedByDate[date][index + 1];
          const currentSender = message.sender ? message.sender.name : '';
          const nextSender = nextMessage.sender ? nextMessage.sender.name : '';
          shouldRenderAvatar =
            currentSender !== nextSender || message.messageType !== nextMessage.messageType;
        }
        return { ...message, shouldRenderAvatar };
      },
    );

    return {
      data: groupedMessages,
      date,
    };
  });
};

export const extractConversationIdFromUrl = ({ url }: { url: string }) => {
  try {
    const conversationIdMatch = url.match(/\/conversations\/(\d+)/);
    const conversationId = conversationIdMatch ? parseInt(conversationIdMatch[1]) : null;
    return conversationId;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
  } catch (error) {
    return null;
  }
};
