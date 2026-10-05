// Conversation Selected Slice is used to manage the selected conversations on bulk actions

import { createSelector, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { RootState } from '@/store';
import { Conversation } from '@/types';

interface SelectedConversationState {
  selectedConversations: {
    [key: number]: Conversation;
  };
}

const initialState: SelectedConversationState = {
  selectedConversations: {},
};

const conversationSelectedSlice = createSlice({
  name: 'conversationSelected',
  initialState,
  reducers: {
    toggleSelection: (state, action: PayloadAction<{ conversation: Conversation }>) => {
      const { conversation } = action.payload;
      const id = conversation.id;

      if (id in state.selectedConversations) {
        const { [id]: removed, ...rest } = state.selectedConversations;
        state.selectedConversations = rest;
      } else {
        state.selectedConversations[id] = conversation;
      }
    },
    clearSelection: state => {
      state.selectedConversations = {};
    },
    selectAll: (state, action: PayloadAction<Conversation[]>) => {
      state.selectedConversations = action.payload.reduce(
        (acc, conversation) => {
          acc[conversation.id] = conversation;
          return acc;
        },
        {} as { [key: number]: Conversation },
      );
    },
  },
});

const selectSelected = (state: RootState) => state.selectedConversation.selectedConversations;

// Boolean projection per row: subscribing to the selection map itself re-rendered
// every list row whenever any conversation was toggled in or out of the selection.
// One shared parameterized instance (see selectTypingUsersByConversationId for the
// interleaving-safety rationale of that pattern).
export const selectIsConversationSelected = createSelector(
  [selectSelected, (_state: RootState, conversationId: number) => conversationId],
  (selected, conversationId) => conversationId in selected,
);

export const selectSelectedConversations = createSelector([selectSelected], selected =>
  Object.values(selected),
);

export const { toggleSelection, clearSelection, selectAll } = conversationSelectedSlice.actions;
export default conversationSelectedSlice.reducer;
