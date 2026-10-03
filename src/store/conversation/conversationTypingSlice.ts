import { createSelector, createSlice, PayloadAction } from '@reduxjs/toolkit';
import { TypingUser } from '@/types';
import { RootState } from '@/store';

interface TypingUserPayload {
  conversationId: number;
  user: TypingUser;
}

interface ConversationTypingState {
  records: { [key: number]: TypingUser[] };
}

const initialState: ConversationTypingState = {
  records: {},
};

const conversationTypingSlice = createSlice({
  name: 'conversationTyping',
  initialState,
  reducers: {
    setTypingUsers: (state, action: PayloadAction<TypingUserPayload>) => {
      const { conversationId, user } = action.payload;
      const records = state.records[conversationId] || [];
      const hasUserRecordAlready = records.some(
        record => record.id === user.id && record.type === user.type,
      );
      if (!hasUserRecordAlready) {
        // Spread the existing map so typing indicators of other conversations survive.
        state.records = {
          ...state.records,
          [conversationId]: [...records, user],
        };
      }
    },
    removeTypingUser: (state, action: PayloadAction<TypingUserPayload>) => {
      const { conversationId, user } = action.payload;
      const records = state.records[conversationId] || [];
      state.records = {
        ...state.records,
        [conversationId]: records.filter(
          record => record.id !== user.id || record.type !== user.type,
        ),
      };
    },
  },
});

export const { setTypingUsers, removeTypingUser } = conversationTypingSlice.actions;

export const selectTypingUsers = (state: RootState) => state.conversationTyping.records;

// Stable selector: one shared instance parameterized by conversation id, with a
// module-level empty fallback. A factory selector (a new createSelector per render)
// plus a fresh `|| []` made useAppSelector see a new reference on every dispatch,
// re-rendering every conversation row on any store update. The lookup itself is a
// cheap object read, so sharing one memoizer across rows is safe even when calls
// interleave.
const EMPTY_TYPING_USERS: TypingUser[] = [];

export const selectTypingUsersByConversationId = createSelector(
  [selectTypingUsers, (_state: RootState, conversationId: number) => conversationId],
  (records, conversationId): TypingUser[] => records[conversationId] ?? EMPTY_TYPING_USERS,
);

export default conversationTypingSlice.reducer;
