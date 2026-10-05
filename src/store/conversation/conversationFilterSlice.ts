// Conversation Filter Slice is used to manage the filters for the conversations screen

import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { ConversationFilterOptions } from '@/types';
import { RootState } from '@/store';

export type FilterState = Record<ConversationFilterOptions, string>;

export const defaultFilterState: FilterState = {
  assignee_type: 'all',
  status: 'unread',
  sort_by: 'last_activity_at_desc',
  inbox_id: '0',
};

// Conversations::SortService removed the legacy aliases ('latest',
// 'sort_on_created_at', 'sort_on_priority') in v3.5.0 and silently falls back
// to latest-activity for unknown values. Translating persisted values here
// keeps the stored filter's meaning instead of letting the sort silently
// stop working; anything outside the current backend scheme falls back to the
// default.
const LEGACY_SORT_BY_MAP: Record<string, string> = {
  latest: 'last_activity_at_desc',
  sort_on_created_at: 'created_at_asc',
  sort_on_priority: 'priority_desc',
};
const ALLOWED_SORT_BY = [
  'last_activity_at_asc',
  'last_activity_at_desc',
  'created_at_asc',
  'created_at_desc',
  'priority_asc',
  'priority_desc',
  'waiting_since_asc',
  'waiting_since_desc',
  'priority_desc_created_at_asc',
  'unread',
];

interface ConversationFilterState {
  filters: FilterState;
}

const initialState: ConversationFilterState = {
  filters: defaultFilterState,
};

// A persisted inbox_id can outlive its inbox (deleted on the server) and a
// persisted status can outlive the agent's role; sending either verbatim gets a
// 404 that (pre-fix) rendered as a fake empty list. resetFilterStateToSafe
// normalizes to defaults at rehydrate time.
export const resetFilterStateToSafe = (
  filters: FilterState,
  validInboxIds: number[],
  isSuperAdmin: boolean,
): FilterState => {
  const safeFilters: FilterState = { ...filters };
  const inboxId = parseInt(safeFilters.inbox_id, 10);
  const inboxExists =
    safeFilters.inbox_id === '0' || (!Number.isNaN(inboxId) && validInboxIds.includes(inboxId));
  if (!inboxExists) {
    safeFilters.inbox_id = defaultFilterState.inbox_id;
  }
  const allowedStatuses: string[] = isSuperAdmin
    ? ['all', 'unread', 'open', 'pending', 'snoozed', 'resolved']
    : ['all', 'unread'];
  if (!allowedStatuses.includes(safeFilters.status)) {
    safeFilters.status = defaultFilterState.status;
  }
  safeFilters.sort_by =
    LEGACY_SORT_BY_MAP[safeFilters.sort_by] ??
    (ALLOWED_SORT_BY.includes(safeFilters.sort_by)
      ? safeFilters.sort_by
      : defaultFilterState.sort_by);
  return safeFilters;
};

const conversationFilterSlice = createSlice({
  name: 'conversationFilter',
  initialState,
  reducers: {
    setSafeFilters: {
      reducer: (
        state,
        action: PayloadAction<{ validInboxIds: number[]; isSuperAdmin: boolean }>,
      ) => {
        state.filters = resetFilterStateToSafe(
          state.filters,
          action.payload.validInboxIds,
          action.payload.isSuperAdmin,
        );
      },
      prepare: (validInboxIds: number[], isSuperAdmin: boolean) => ({
        payload: { validInboxIds, isSuperAdmin },
      }),
    },
    setFilters: (
      state,
      action: PayloadAction<{ key: ConversationFilterOptions; value: string }>,
    ) => {
      const { key, value } = action.payload;
      state.filters[key] = value;
    },
    resetFilters: state => {
      state.filters = defaultFilterState;
    },
  },
});

export const { setFilters, resetFilters, setSafeFilters } = conversationFilterSlice.actions;

export const selectFilters = (state: RootState) => state.conversationFilter.filters;

export default conversationFilterSlice.reducer;
