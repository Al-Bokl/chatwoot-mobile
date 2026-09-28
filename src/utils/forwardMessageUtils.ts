import type { Conversation } from '@/types';

// The forward sheet shares the conversations store with the conversations list. Deep links
// and direct navigation can open a chat without that store ever being populated, so an
// empty store is the signal for the sheet to fetch destinations from the backend itself.
// A populated store is reused as-is to avoid redundant requests.
export const shouldFetchForwardDestinations = (conversationCount: number): boolean =>
  conversationCount === 0;

export const getForwardDestinations = (
  conversations: Conversation[],
  sourceConversationId: number,
  searchTerm: string,
): Conversation[] => {
  const term = searchTerm.trim().toLowerCase();
  return conversations
    .filter(conversation => conversation.id !== sourceConversationId)
    .filter(conversation => {
      if (!term) {
        return true;
      }
      const senderName = (conversation.meta?.sender?.name || '').toLowerCase();
      const senderPhone = (conversation.meta?.sender?.phoneNumber || '').toLowerCase();
      return (
        senderName.includes(term) ||
        senderPhone.includes(term) ||
        String(conversation.id).includes(term)
      );
    });
};
