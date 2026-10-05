import authReducer, { logout, resetAuth, setAccount } from '@/store/auth/authSlice';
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
    accessToken: null,
    uiFlags: {
      isLoggingIn: false,
      isResettingPassword: false,
    },
    headers: null,
    error: null,
  };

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
    accessToken: 'token',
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
    });
  });
});
