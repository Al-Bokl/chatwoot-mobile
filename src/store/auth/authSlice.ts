import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { authActions } from './authActions';
import { User } from '@/types/User';
import { AuthHeaders, LimitedSession } from './authTypes';
export interface AuthState {
  user: User | null;
  uiFlags: {
    isLoggingIn: boolean;
  };
  headers: AuthHeaders | null;
  error: string | null;
  /** Sessions offered for revocation when the backend answers login with 409. */
  sessionLimitSessions: LimitedSession[] | null;
}
const initialState: AuthState = {
  user: null,
  uiFlags: {
    isLoggingIn: false,
  },
  headers: null,
  error: null,
  sessionLimitSessions: null,
};
export const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    logout: state => {
      // in rootReducer, there is an action to CLEAR the complete Redux Store's state
    },
    resetAuth: state => {
      state.user = null;
      state.headers = null;
      state.error = null;
      state.sessionLimitSessions = null;
      state.uiFlags = {
        isLoggingIn: false,
      };
    },
    clearSessionLimit: state => {
      state.sessionLimitSessions = null;
    },
    setCurrentUserAvailability(state, action) {
      const { users } = action.payload;
      const userId = state.user?.id;

      // Only proceed if we have a valid user and matching availability data
      if (!userId || !users[userId] || !state.user?.accounts) {
        return;
      }

      const newAvailability = users[userId];
      let needsUpdate = false;

      // Update the accounts array with the new availability
      const updatedAccounts = state.user.accounts.map(account => {
        if (account.id === state.user?.account_id) {
          // Since this event triggers frequently, we should verify if a state update is necessary to prevent unnecessary component re-renders.
          const shouldUpdateAccount =
            !account.availability || // availability doesn't exist
            account.availability !== newAvailability || // availability doesn't match
            account.availability_status !== newAvailability; // availability_status doesn't match
          if (shouldUpdateAccount) {
            needsUpdate = true;
            return {
              ...account,
              availability: newAvailability,
              availability_status: newAvailability,
            };
          }
        }
        return account;
      });
      if (needsUpdate) {
        state.user = {
          ...state.user,
          accounts: updatedAccounts,
        };
      }
    },
    setAccount: (state, action) => {
      if (state.user) {
        state.user.account_id = action.payload;
      }
    },
    // Stores devise_token_auth headers rotated by the server on any response, so the
    // session survives servers that enable change_headers_on_each_request.
    setHeaders: (state, action: PayloadAction<AuthHeaders>) => {
      if (action.payload) {
        state.headers = { ...state.headers, ...action.payload };
      }
    },
  },
  extraReducers: builder => {
    builder
      .addCase(authActions.login.pending, state => {
        state.uiFlags.isLoggingIn = true;
        state.error = null;
        state.sessionLimitSessions = null;
      })
      .addCase(authActions.login.fulfilled, (state, action) => {
        state.user = action.payload.user;
        state.headers = action.payload.headers;
        state.uiFlags.isLoggingIn = false;
        state.error = null;
        state.sessionLimitSessions = null;
      })
      .addCase(authActions.getProfile.fulfilled, (state, action) => {
        // Keep the locally selected account if a switch's profile refresh resolves with a
        // stale account_id, but only while it's still a member account; otherwise adopt the
        // refreshed active account (e.g. access to the previous account was removed).
        const activeAccountId = state.user?.account_id;
        const mergedUser = { ...state.user, ...action.payload } as User;
        const keepLocalAccount =
          activeAccountId != null &&
          (mergedUser.accounts ?? []).some(
            account => Number(account.id) === Number(activeAccountId),
          );
        state.user = {
          ...mergedUser,
          ...(keepLocalAccount ? { account_id: activeAccountId } : {}),
        };
      })
      .addCase(authActions.login.rejected, (state, action) => {
        state.uiFlags.isLoggingIn = false;
        state.error = action.payload?.errors[0] ?? null;
        state.sessionLimitSessions = action.payload?.sessionLimitSessions ?? null;
      })
      .addCase(authActions.resetPassword.pending, state => {
        state.error = null;
      })
      .addCase(authActions.resetPassword.fulfilled, state => {
        state.error = null;
      })
      .addCase(authActions.resetPassword.rejected, () => {})
      .addCase(authActions.updateAvailability.fulfilled, (state, action) => {
        state.user = {
          ...state.user,
          ...action.payload.user,
        };
      });
  },
});
export const {
  logout,
  setAccount,
  setHeaders,
  resetAuth,
  setCurrentUserAvailability,
  clearSessionLimit,
} = authSlice.actions;
export default authSlice.reducer;
