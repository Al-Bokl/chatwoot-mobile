import type { RootState } from '@/store';
import type { Conversation } from '@/types';
import { getFilteredConversations, selectAllConversations } from '../conversationSelectors';
import { defaultFilterState } from '../conversationFilterSlice';
import { conversation } from './conversationMockData';

const buildState = (entities: Record<number, Conversation | undefined>) =>
  ({
    conversations: {
      ids: Object.keys(entities).map(Number),
      entities,
    },
  }) as unknown as RootState;

describe('getFilteredConversations', () => {
  const assignedToMe = { ...conversation, id: 1 };
  const userId = assignedToMe.meta.assignee.id;

  it('skips ids without a record', () => {
    const state = buildState({ 1: assignedToMe, 2: undefined });

    expect(getFilteredConversations(state, defaultFilterState, userId)).toEqual([assignedToMe]);
  });

  it('skips records without meta when filtering by assignee', () => {
    const withoutMeta = { ...conversation, id: 3, meta: undefined } as unknown as Conversation;
    const state = buildState({ 1: assignedToMe, 3: withoutMeta });
    const filters = { ...defaultFilterState, assignee_type: 'me' };

    expect(getFilteredConversations(state, filters, userId)).toEqual([assignedToMe]);
  });

  it('includes records without meta when no assignee filter is applied', () => {
    const withoutMeta = { ...conversation, id: 3, meta: undefined } as unknown as Conversation;
    const state = buildState({ 1: assignedToMe, 3: withoutMeta });

    expect(getFilteredConversations(state, defaultFilterState, userId)).toEqual([
      assignedToMe,
      withoutMeta,
    ]);
  });

  it('treats a record without meta as unassigned', () => {
    const withoutMeta = { ...conversation, id: 3, meta: undefined } as unknown as Conversation;
    const state = buildState({ 1: assignedToMe, 3: withoutMeta });
    const filters = { ...defaultFilterState, assignee_type: 'unassigned' };

    expect(getFilteredConversations(state, filters, userId)).toEqual([withoutMeta]);
  });

  it('leaves the memoized source array unsorted', () => {
    const older = { ...conversation, id: 1, lastActivityAt: 1 };
    const newer = { ...conversation, id: 2, lastActivityAt: 2 };
    const state = buildState({ 1: older, 2: newer });
    const source = selectAllConversations(state);

    getFilteredConversations(state, defaultFilterState, userId);

    expect(source.map(({ id }) => id)).toEqual([1, 2]);
  });
});

describe('getFilteredConversations with the unread filter', () => {
  // The server pages (status=open + unread=true) into the same entities; the
  // selector's local check is the realtime reconciliation on top of them.
  const unreadFilters = { ...defaultFilterState, status: 'unread' };
  const userId = conversation.meta.assignee.id;
  const unreadOpen = { ...conversation, id: 1, status: 'open' as const, unreadCount: 2 };

  it('shows open conversations with unread messages', () => {
    const readOpen = { ...conversation, id: 2, status: 'open' as const, unreadCount: 0 };
    const resolvedUnread = { ...conversation, id: 3, status: 'resolved' as const, unreadCount: 2 };
    const state = buildState({ 1: unreadOpen, 2: readOpen, 3: resolvedUnread });

    expect(getFilteredConversations(state, unreadFilters, userId)).toEqual([unreadOpen]);
  });

  it('drops a conversation once it is read (realtime >0 -> 0)', () => {
    const state = buildState({ 1: { ...unreadOpen, unreadCount: 0 } });

    expect(getFilteredConversations(state, unreadFilters, userId)).toEqual([]);
  });

  it('drops a conversation that is resolved while unread', () => {
    const state = buildState({ 1: { ...unreadOpen, status: 'resolved' } });

    expect(getFilteredConversations(state, unreadFilters, userId)).toEqual([]);
  });

  it('re-admits a reopened conversation that is still unread', () => {
    const reopened = { ...conversation, id: 1, status: 'open' as const, unreadCount: 2 };
    const state = buildState({ 1: reopened });

    expect(getFilteredConversations(state, unreadFilters, userId)).toEqual([reopened]);
  });

  it('treats a conversation without an unreadCount as read', () => {
    const withoutCount = { ...unreadOpen, unreadCount: undefined } as unknown as Conversation;
    const state = buildState({ 1: withoutCount });

    expect(getFilteredConversations(state, unreadFilters, userId)).toEqual([]);
  });

  it('still applies the inbox filter inside the unread view', () => {
    const otherInbox = { ...unreadOpen, id: 2, inboxId: 999 };
    const state = buildState({ 1: unreadOpen, 2: otherInbox });
    const filters = { ...unreadFilters, inbox_id: '1' };

    expect(getFilteredConversations(state, filters, userId)).toEqual([unreadOpen]);
  });
});
