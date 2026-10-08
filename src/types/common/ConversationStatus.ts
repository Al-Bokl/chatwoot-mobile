export type ConversationStatus = 'open' | 'resolved' | 'pending' | 'snoozed' | 'all';

// 'unread' is a view over open conversations (server: unread=true), not an API
// conversation status; it exists only on the filter side of the union.
export type AllStatusTypes = ConversationStatus | 'all' | 'unread';

// Only 'last_activity_at_desc' (Latest) is supported for conversation sorting.
export type SortTypes = 'last_activity_at_desc';

export type AssigneeTypes = 'me' | 'unassigned' | 'all';

export type StatusCollection = { id: AllStatusTypes; icon: React.ReactNode };

export const AssigneeOptions: Record<AssigneeTypes, string> = {
  me: 'Mine',
  unassigned: 'Unassigned',
  all: 'All',
};

export const StatusOptions: Record<AllStatusTypes, string> = {
  all: 'All',
  unread: 'Unread',
  open: 'Open',
  resolved: 'Resolved',
  pending: 'Pending',
  snoozed: 'Snoozed',
};

export const SortOptions: Record<SortTypes, string> = {
  last_activity_at_desc: 'Latest',
};

export const PriorityOptions: Record<string, string> = {
  none: 'None',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};
