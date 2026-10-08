// Conversation Filter Slice is used to manage the filters for the conversations screen

import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { REHYDRATE } from 'redux-persist';
import { ConversationFilterOptions } from '@/types';
import { RootState } from '@/store';

export type FilterState = Record<ConversationFilterOptions, string>;

export const defaultFilterState: FilterState = {
  assignee_type: 'all',
  status: 'unread',
  sort_by: 'last_activity_at_desc',
  inbox_id: '0',
};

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
  safeFilters.sort_by = defaultFilterState.sort_by;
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
      if (key === 'sort_by') {
        state.filters.sort_by = defaultFilterState.sort_by;
        return;
      }
      state.filters[key] = value;
    },
    resetFilters: state => {
      state.filters = defaultFilterState;
    },
  },
  extraReducers: builder => {
    builder.addMatcher(
      (action): action is PayloadAction<{ conversationFilter?: { filters?: FilterState } }> =>
        action.type === REHYDRATE,
      (state, action) => {
        if (action.payload?.conversationFilter?.filters) {
          state.filters = {
            ...action.payload.conversationFilter.filters,
            sort_by: defaultFilterState.sort_by,
          };
        }
      },
    );
  },
});

export const { setFilters, resetFilters, setSafeFilters } = conversationFilterSlice.actions;

export const selectFilters = (state: RootState) => state.conversationFilter.filters;

export default conversationFilterSlice.reducer;
