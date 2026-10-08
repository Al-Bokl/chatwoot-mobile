/* eslint-disable @typescript-eslint/no-explicit-any */
import camelcaseKeys from 'camelcase-keys';
import { getUnixTime, parseISO } from 'date-fns';
import {
  Contact,
  Conversation,
  Message,
  ConversationMeta,
  ConversationListMeta,
  Agent,
  TypingData,
  CustomAttribute,
  CannedResponse,
} from '@/types';
import type { Inbox } from '@/types/Inbox';

// Conversation timestamp fields the app consumes as numeric Unix SECONDS
// (UnixTimestamp). The backend sends epoch integers on today's endpoints, but
// Rails' default datetime serialization (ISO-8601 strings) leaks through on
// fields/endpoints that skip the explicit .to_i (e.g. snoozed_until,
// first_reply_created_at on realtime payloads) and on any older payload a
// deployed build may still produce. A string reaching the sort comparator or
// the stale-update guard silently breaks ordering (NaN comparisons), so every
// ingress path normalizes through toUnixTimestamp.
export const CONVERSATION_TIMESTAMP_KEYS = [
  'lastActivityAt',
  'createdAt',
  'updatedAt',
  'timestamp',
  'agentLastSeenAt',
  'assigneeLastSeenAt',
  'contactLastSeenAt',
  'firstReplyCreatedAt',
  'waitingSince',
  'snoozedUntil',
] as const;

/**
 * Accepts the epoch number the API normally sends or an ISO-8601 string and
 * returns Unix seconds. Numbers pass through untouched (getUnixTime would
 * reinterpret a raw epoch as milliseconds); unparsable input returns null so
 * callers can keep their own fallback instead of persisting NaN.
 */
export const toUnixTimestamp = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const seconds = getUnixTime(parseISO(value));
    return Number.isFinite(seconds) ? seconds : null;
  }
  return null;
};

// Rewrites ISO-string values on the timestamp keys above in place. The input
// is always a freshly built object (camelcaseKeys output / a spread), so no
// caller-held state is mutated; unparsable strings are left as-is.
const normalizeConversationTimestamps = (
  conversation: Record<string, unknown>,
): Record<string, unknown> => {
  for (const key of CONVERSATION_TIMESTAMP_KEYS) {
    const value = conversation[key];
    if (typeof value === 'string') {
      const normalized = toUnixTimestamp(value);
      if (normalized != null) {
        conversation[key] = normalized;
      }
    }
  }
  return conversation;
};

export const transformConversation = (conversation: any): Conversation => {
  // Exclude the heavy arrays from the deep camelCase clone: `messages` is merged
  // separately by addOrUpdateMessage (already camelCased per message) and
  // `last_non_activity_message` is transformed below. Deep-cloning them here
  // duplicated work on every realtime conversation event, which fires far more
  // often than the message events themselves.
  const { messages, last_non_activity_message: lastNonActivityMessage, ...rest } = conversation;

  const transformed = camelcaseKeys(rest, { deep: true }) as unknown as Conversation;

  const withMessages = {
    ...transformed,
    // The list endpoint omits messages for some conversations, while selectors
    // and reducers index into the array unconditionally. Messages still need
    // camelCasing (they are consumed as camelCase elsewhere), just not the
    // recursive walk over every nested key of the conversation wrapper.
    messages: (messages ?? transformed.messages ?? []).map((message: Message) =>
      camelcaseKeys(message, { deep: true }),
    ),
    ...(lastNonActivityMessage !== undefined
      ? {
          lastNonActivityMessage: camelcaseKeys(lastNonActivityMessage, {
            deep: true,
          }),
        }
      : {}),
  };

  // Timestamp fields are normalized to numeric Unix seconds in one place so the
  // sort comparator and stale-update guard never see ISO strings (see above).
  return normalizeConversationTimestamps(
    withMessages as unknown as Record<string, unknown>,
  ) as unknown as Conversation;
};

export const transformContact = (contact: any): Contact => {
  return camelcaseKeys(contact, { deep: true }) as unknown as Contact;
};

export const transformInbox = (inbox: any): Inbox => {
  return camelcaseKeys(inbox, { deep: true }) as unknown as Inbox;
};

export const transformMessage = (message: any): Message => {
  return camelcaseKeys(message, { deep: true }) as unknown as Message;
};

export const transformConversationListMeta = (meta: any): ConversationListMeta => {
  return camelcaseKeys(meta, { deep: true }) as unknown as ConversationListMeta;
};

export const transformConversationMeta = (meta: any): ConversationMeta => {
  return camelcaseKeys(meta, { deep: true }) as unknown as ConversationMeta;
};

export const transformInboxAgent = (agent: any): Agent => {
  return camelcaseKeys(agent, { deep: true }) as unknown as Agent;
};

export const transformTypingData = (typingData: any): TypingData => {
  return camelcaseKeys(typingData, { deep: true }) as unknown as TypingData;
};

export const transformCustomAttribute = (customAttribute: any): CustomAttribute => {
  return camelcaseKeys(customAttribute, { deep: true }) as unknown as CustomAttribute;
};

export const transformCannedResponse = (cannedResponse: any): CannedResponse => {
  return camelcaseKeys(cannedResponse, { deep: true }) as unknown as CannedResponse;
};
