import authReducer, {
  logout,
  resetAuth,
  setAccount,
  clearSessionLimit,
} from '@/store/auth/authSlice';
import { mockUser } from './authMockData';
import { AuthState } from '@/store/auth/authSlice';
import { authActions } from '@/store/auth/authActions';
import { AvailabilityStatus, UserRole } from '@/types';

jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('Auth Slice', () => {
  const initialState: AuthState = {
    user: null,
    uiFlags: {
      isLoggingIn: false,
    },
    headers: null,
    error: null,
    sessionLimitSessions: null,
  };

  const limitedSessions = [
    {
      id: 41,
      browser_name: 'Chrome',
      browser_version: '126.0',
      device_name: 'iPhone',
      platform_name: 'iOS',
      platform_version: '17.5',
      ip_address: '1.2.3.4',
      city: 'Riyadh',
      country: 'SA',
      last_activity_at: '2026-10-05T10:00:00Z',
      created_at: '2026-10-01T09:00:00Z',
    },
  ];

  const loggedInState = {
    ...initialState,
    user: {
      ...mockUser,
      accounts: [],
      pubsub_token: 'token',
      avatar_url: 'url',
      available_name: 'name',
      role: 'agent' as UserRole,
      identifier_hash: 'hash',
      availability: 'online',
      thumbnail: 'thumbnail',
      availability_status: 'online' as AvailabilityStatus,
      type: 'user',
    },
    headers: { 'access-token': 'token', uid: 'uid', client: 'client' },
  };

  it('should handle initial state', () => {
    expect(authReducer(undefined, { type: 'unknown' })).toEqual(initialState);
  });

  describe('basic reducers', () => {
    it('should handle logout', () => {
      expect(() => authReducer(loggedInState, logout())).not.toThrow();
    });

    it('should handle resetAuth', () => {
      expect(authReducer(loggedInState, resetAuth())).toEqual(initialState);
    });

    it('should handle setAccount', () => {
      const state = {
        ...initialState,
        user: {
          ...mockUser,
          accounts: [],
          role: 'agent' as UserRole,
          availability_status: 'online' as AvailabilityStatus,
          pubsub_token: 'token',
          avatar_url: 'url',
          available_name: 'name',
          identifier_hash: 'hash',
          availability: 'online',
          thumbnail: 'thumbnail',
          type: 'user',
        },
      };
      expect(authReducer(state, setAccount(123))).toEqual(state);
    });
  });

  describe('setCurrentUserAvailability', () => {
    it('should handle login failure', () => {
      const error = 'Invalid credentials';
      const action = {
        type: authActions.login.rejected.type,
        payload: { errors: [error] },
      };
      const state = authReducer(initialState, action);

      expect(state.uiFlags.isLoggingIn).toBe(false);
      expect(state.error).toBe(error);
      expect(state.sessionLimitSessions).toBeNull();
    });
  });

  describe('session limit (409)', () => {
    it('stores the offered sessions when login is rejected by the session limit', () => {
      const action = {
        type: authActions.login.rejected.type,
        payload: { success: false, errors: [], sessionLimitSessions: limitedSessions },
      };
      const state = authReducer(initialState, action);

      expect(state.error).toBeNull();
      expect(state.uiFlags.isLoggingIn).toBe(false);
      expect(state.sessionLimitSessions).toEqual(limitedSessions);
    });

    it('clears the offered sessions on a new login attempt', () => {
      const limitedState = {
        ...initialState,
        sessionLimitSessions: limitedSessions,
        uiFlags: { isLoggingIn: true },
      };
      const state = authReducer(limitedState, { type: authActions.login.pending.type });
      expect(state.sessionLimitSessions).toBeNull();
    });

    it('clears the offered sessions on a fulfilled login', () => {
      const limitedState = { ...initialState, sessionLimitSessions: limitedSessions };
      const state = authReducer(limitedState, {
        type: authActions.login.fulfilled.type,
        payload: { user: loggedInState.user, headers: loggedInState.headers },
      });
      expect(state.sessionLimitSessions).toBeNull();
      expect(state.user).toBeTruthy();
    });

    it('clears the offered sessions through clearSessionLimit (cancel)', () => {
      const limitedState = { ...initialState, sessionLimitSessions: limitedSessions };
      const state = authReducer(limitedState, clearSessionLimit());
      expect(state.sessionLimitSessions).toBeNull();
      expect(state.user).toBeNull();
    });

    it('clears the offered sessions through resetAuth', () => {
      const limitedState = { ...initialState, sessionLimitSessions: limitedSessions };
      const state = authReducer(limitedState, resetAuth());
      expect(state.sessionLimitSessions).toBeNull();
    });
  });
});
