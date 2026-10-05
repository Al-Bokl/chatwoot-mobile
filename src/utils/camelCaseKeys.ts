/* eslint-disable @typescript-eslint/no-explicit-any */
import camelcaseKeys from 'camelcase-keys';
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

export const transformConversation = (conversation: any): Conversation => {
  // Exclude the heavy arrays from the deep camelCase clone: `messages` is merged
  // separately by addOrUpdateMessage (already camelCased per message) and
  // `last_non_activity_message` is transformed below. Deep-cloning them here
  // duplicated work on every realtime conversation event, which fires far more
  // often than the message events themselves.
  const { messages, last_non_activity_message: lastNonActivityMessage, ...rest } = conversation;

  const transformed = camelcaseKeys(rest, { deep: true }) as unknown as Conversation;

  return {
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
  } as Conversation;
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
